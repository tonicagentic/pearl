import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { fetchBillingStatus } from "./billing-client";
import {
  captureMobileEvent,
  identifyPostHogUser,
  resetPostHogUser,
} from "./posthog";
import {
  AGENT_URL,
  getAuthCookie,
  restoreAgentUrl,
  setAuthCookie,
} from "./eve-transport";
import {
  clearSession,
  loadSession,
  onSessionInvalid,
  saveSession,
} from "./session-store";
import {
  clearDemoViewingState,
  loadDemoViewingState,
  requestDemoProfileReturn,
  requestDemoProfileSwitch,
  saveDemoViewingState,
  type DemoViewingState,
} from "./demo-profile-switch";
import {
  sweepTempCacheFiles,
  wipeLocalAccountData,
} from "./local-data-wipe";
import { currentStore, eraseStore, lockStore } from "./offline/store";
import {
  clearMediaDiskCache,
  setMediaCacheAccountScope,
} from "./media-disk-cache";
import {
  setConnectedAgentsCache,
  setRemoteAgentSelection,
} from "./remote-agent-selection";
import { setEphemeralMode } from "./ephemeral-mode";
import {
  enterPinnedChatsDemoScope,
  exitPinnedChatsDemoScope,
  resetPinnedChatsSession,
} from "./pinned-chats";
import { setPendingSeedMessage } from "./pending-seed-message";
import { setPendingQuoteScroll } from "./pending-quote-scroll";
import {
  clearAppIconBadge,
  unregisterForPushNotifications,
} from "./push-notifications";
import {
  describeAppleSignInError,
  describeGoogleSignInError,
  requestAppleIdToken,
  requestGoogleIdToken,
} from "./social-auth";

export type SignInState =
  | "idle"
  | "signing-in"
  | "awaiting-verification"
  | "error";

/** Window-relative frame of the auth CTA used to morph into the composer. */
export type AuthCtaFrame = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type AuthHandOff = {
  readonly from: AuthCtaFrame;
};

type AuthContextValue = {
  readonly signedIn: boolean;
  readonly viewerId: string | null;
  /** True while the session belongs to a better-auth anonymous guest. */
  readonly isAnonymous: boolean;
  /**
   * Guest hit the free-message limit — show the signup card instead of the
   * Subscribe empty state.
   */
  readonly needsSignup: boolean;
  /** Email of the signed-in account. */
  readonly viewerEmail: string | null;
  /** better-auth `user.name` for the Profile initials / Account screen. */
  readonly viewerName: string | null;
  /** better-auth `user.image` (URL or data URL) for the user's avatar. */
  readonly viewerImage: string | null;
  /**
   * True once the initial session profile probe has settled (or no session is
   * pending), so greeting copy can animate in with the final display name.
   */
  readonly viewerProfileReady: boolean;
  /** True while the Keychain session is being restored on cold start. */
  readonly restoring: boolean;
  /**
   * False after a known denial until a successful status check or upgrade.
   * This never gates access to saved data.
   */
  readonly billingReady: boolean;
  /**
   * Set only after an interactive sign-in / sign-up so the gate can morph the
   * CTA into the composer. Cold-start restore never sets this.
   */
  readonly authHandOff: AuthHandOff | null;
  readonly signInState: SignInState;
  readonly signInError: string | null;
  readonly pendingVerificationEmail: string | null;
  readonly signIn: (
    email: string,
    password: string,
    handOffFrom?: AuthCtaFrame | null,
  ) => Promise<void>;
  readonly signUp: (
    email: string,
    password: string,
    handOffFrom?: AuthCtaFrame | null,
  ) => Promise<void>;
  readonly resendVerificationEmail: (email?: string) => Promise<boolean>;
  readonly verifyEmailToken: (token: string) => Promise<boolean>;
  readonly verifyEmailCode: (email: string, code: string) => Promise<boolean>;
  readonly clearPendingVerification: () => void;
  /** Native Google ID token → better-auth bearer session. */
  readonly signInWithGoogle: (handOffFrom?: AuthCtaFrame | null) => Promise<void>;
  /** Native Apple ID token → better-auth bearer session (iOS). */
  readonly signInWithApple: (handOffFrom?: AuthCtaFrame | null) => Promise<void>;
  /** Returns true when the request was accepted (email may or may not exist). */
  readonly requestPasswordReset: (email: string) => Promise<boolean>;
  readonly resetPassword: (
    token: string,
    newPassword: string,
  ) => Promise<void>;
  /**
   * Whether this email already has an account. Used to route the email-first
   * gate into “Welcome back” (sign-in) vs create-password (sign-up).
   * Null when the probe fails — caller should keep the current flow.
   */
  readonly checkEmailExists: (email: string) => Promise<boolean | null>;
  /** Re-check guest message allowance after a send. */
  readonly refreshGuestGate: (reason?: "denied") => Promise<void>;
  readonly completeAuthHandOff: () => void;
  readonly markBillingReady: () => void;
  /** Updates the cached display name after Account saves. */
  readonly setViewerName: (name: string | null) => void;
  /** Updates the cached profile photo after Account saves. */
  readonly setViewerImage: (image: string | null) => void;
  /** Updates the cached email address after Account updates email. */
  readonly setViewerEmail: (email: string | null) => void;
  readonly demoViewing: DemoViewingState | null;
  readonly switchToDemoProfile: (profileId: string) => Promise<void>;
  readonly returnFromDemoProfile: () => Promise<void>;
  readonly signOut: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Auth gate shared by every route: the sign-in screen, the chat, and the
 * issues screen all read the same state, and the session cookie set here is
 * what the eve transport and the /api/issues client send.
 *
 * The cookie is mirrored into the device Keychain (session-store.ts) so the
 * session survives app restarts; a stored cookie that starts failing with 401
 * (server-side expiry) clears both copies via the invalidation listener.
 */
type AuthTokenResult = {
  readonly credential: string | null;
  readonly userId: string | null;
  readonly name: string | null;
  readonly image: string | null;
  readonly isAnonymous: boolean;
};

function idFromAuthUser(user: unknown) {
  return user && typeof user === "object" && "id" in user && typeof user.id === "string"
    ? user.id : null;
}

function nameFromAuthUser(user: unknown): string | null {
  if (!user || typeof user !== "object") return null;
  const name = (user as { name?: unknown }).name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

function emailFromAuthUser(user: unknown): string | null {
  if (!user || typeof user !== "object") return null;
  const email = (user as { email?: unknown }).email;
  return typeof email === "string" && email.trim()
    ? email.trim().toLowerCase()
    : null;
}

function imageFromAuthUser(user: unknown): string | null {
  if (!user || typeof user !== "object") return null;
  const image = (user as { image?: unknown }).image;
  return typeof image === "string" && image.trim() ? image.trim() : null;
}

function isAnonymousFromUser(user: unknown): boolean {
  if (!user || typeof user !== "object") return false;
  return Boolean((user as { isAnonymous?: unknown }).isAnonymous);
}

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [needsSignup, setNeedsSignup] = useState(false);
  const [viewerEmail, setViewerEmail] = useState<string | null>(null);
  const [viewerName, setViewerName] = useState<string | null>(null);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [viewerProfileReady, setViewerProfileReady] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [billingReady, setBillingReady] = useState(true);
  const [authHandOff, setAuthHandOff] = useState<AuthHandOff | null>(null);
  const [signInState, setSignInState] = useState<SignInState>("idle");
  const [signInError, setSignInError] = useState<string | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<
    string | null
  >(null);
  const [demoViewing, setDemoViewing] = useState<DemoViewingState | null>(null);

  const billingGeneration = useRef(0);
  const refreshBillingGate = useCallback(async (reason?: "denied") => {
    const credential = getAuthCookie();
    const generation = ++billingGeneration.current;
    // A 402 is authoritative even if the status endpoint is unreachable.
    if (reason === "denied") setBillingReady(false);
    try {
      const status = await fetchBillingStatus();
      if (!status || credential !== getAuthCookie() || generation !== billingGeneration.current) return;
      if (!status.enabled) {
        setBillingReady(true);
        setNeedsSignup(false);
        return;
      }
      if (status.guest) {
        setIsAnonymous(true);
        setNeedsSignup(Boolean(status.needsSignup));
        // Guests always keep chat chrome; the signup card owns the stop.
        setBillingReady(true);
        return;
      }
      setIsAnonymous(false);
      setNeedsSignup(false);
      // This controls paid actions, never access to the workspace.
      setBillingReady(Boolean(status.exempt || status.allowed));
    } catch {
      // Retain a known denial through a network failure. The server checks
      // every turn even if this device has never received a billing status.
    }
  }, []);

  const activeCredential = signedIn ? getAuthCookie() : null;
  const refreshGuestGate = useCallback(async (reason?: "denied") => {
    // A response from a previous session must not block the new account.
    if (!activeCredential || activeCredential !== getAuthCookie()) return;
    if (reason === "denied" && isAnonymous) setNeedsSignup(true);
    await refreshBillingGate(reason);
  }, [activeCredential, isAnonymous, refreshBillingGate]);

  const readSessionUser = useCallback(async (credential: string) => {
    try {
      const response = await fetch(`${AGENT_URL}/api/auth/get-session`, {
        method: "GET",
        headers: {
          authorization: `Bearer ${credential}`,
        },
        cache: "no-store",
      });
      if (!response.ok) return null;
      const body = (await response.json().catch(() => null)) as {
        user?: unknown;
      } | null;
      return body?.user ?? null;
    } catch {
      return null;
    }
  }, []);

  /**
   * Probe the stored bearer. `invalid` clears the session; `unknown` (network /
   * 5xx) keeps the local session so a flaky agent URL doesn’t trap the user on
   * the sign-in intro.
   */
  const probeSession = useCallback(
    async (
      credential: string,
    ): Promise<
      | { status: "ok"; user: unknown }
      | { status: "invalid" }
      | { status: "unknown" }
    > => {
      try {
        const response = await fetch(`${AGENT_URL}/api/auth/get-session`, {
          method: "GET",
          headers: {
            authorization: `Bearer ${credential}`,
          },
          cache: "no-store",
        });
        if (response.status === 401) return { status: "invalid" };
        if (!response.ok) return { status: "unknown" };
        const body = (await response.json().catch(() => null)) as {
          user?: unknown;
        } | null;
        const user = body?.user ?? null;
        if (!user || isAnonymousFromUser(user)) return { status: "invalid" };
        return { status: "ok", user };
      } catch {
        return { status: "unknown" };
      }
    },
    [],
  );

  const refreshViewerName = useCallback(
    async (credential: string) => {
      try {
        const user = await readSessionUser(credential);
        const name = nameFromAuthUser(user);
        if (name) setViewerName(name);
        if (user) {
          setViewerImage(imageFromAuthUser(user));
          setIsAnonymous(isAnonymousFromUser(user));
        }
      } finally {
        setViewerProfileReady(true);
      }
    },
    [readSessionUser],
  );

  useEffect(() => {
    setMediaCacheAccountScope(signedIn && viewerId ? `${AGENT_URL}:${viewerId}` : null);
  }, [signedIn, viewerId]);

  useEffect(() => {
    if (signedIn && viewerId) identifyPostHogUser(viewerId);
  }, [signedIn, viewerId]);

  useEffect(() => {
    let active = true;
    void loadDemoViewingState().then((state) => {
      if (active) {
        setDemoViewing(state);
        if (state) enterPinnedChatsDemoScope();
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Cold-start restore: agent URL first (so API calls hit the right host),
  // then the stored session. If Keychain has a credential, enter the app
  // immediately — don’t block on the intro while get-session round-trips.
  // Only clear the session when the server proves it’s dead (401 / anonymous).
  useEffect(() => {
    let cancelled = false;
    sweepTempCacheFiles();

    void (async () => {
      try {
        await restoreAgentUrl();
        if (cancelled) return;
        const session = await loadSession();
        if (cancelled) return;
        if (session && (!session.server || session.server === AGENT_URL)) {
          setAuthCookie(session.cookie);
          setViewerId(session.userId ?? null);
          setViewerEmail(session.email || null);
          setIsAnonymous(false);
          setSignedIn(true);
          // Leave the splash / sign-in gate before the network probe finishes.
          if (!cancelled) setRestoring(false);

          const probe = await probeSession(session.cookie);
          if (cancelled || getAuthCookie() !== session.cookie) return;
          if (probe.status === "invalid" || (probe.status === "ok" && session.userId && session.userId !== idFromAuthUser(probe.user))) {
            lockStore();
            setViewerId(null);
            setAuthCookie(null);
            await clearSession();
            setViewerEmail(null);
            setViewerName(null);
            setViewerImage(null);
            setIsAnonymous(false);
            setSignedIn(false);
            return;
          }
          if (probe.status === "ok") {
            const id = idFromAuthUser(probe.user);
            const email = emailFromAuthUser(probe.user);
            if (
              id &&
              (!session.userId || (email !== null && email !== session.email))
            ) {
              await saveSession(
                session.cookie,
                email ?? session.email,
                id,
                AGENT_URL,
              );
              if (cancelled || getAuthCookie() !== session.cookie) return;
              setViewerId(id);
            }
            if (email) setViewerEmail(email);
            const name = nameFromAuthUser(probe.user);
            if (name) setViewerName(name);
            setViewerImage(imageFromAuthUser(probe.user));
          }
          setViewerProfileReady(true);
          await refreshBillingGate();
          return;
        }
      } catch {
        // Corrupt storage: fall through to sign-in.
      } finally {
        if (!cancelled) {
          setRestoring(false);
          setViewerProfileReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [probeSession, refreshBillingGate]);

  const commitSession = useCallback(
    async (
      credential: string,
      email: string,
      handOffFrom?: AuthCtaFrame | null,
      name?: string | null,
      anonymous = false,
      image?: string | null,
      userId?: string | null,
    ) => {
      const id = userId ?? idFromAuthUser(await readSessionUser(credential));
      if (!id) throw new Error("Couldn't confirm your account. Reconnect to sign in.");
      await saveSession(credential, email, id, AGENT_URL);
      identifyPostHogUser(id);
      captureMobileEvent("user_signed_in", { method: "session" });
      setViewerId(id);
      setAuthCookie(credential);
      setViewerEmail(anonymous ? null : email);
      setIsAnonymous(anonymous);
      setNeedsSignup(false);
      if (image !== undefined) {
        setViewerImage(image);
      }
      if (name && image !== undefined) {
        setViewerName(name);
        setViewerProfileReady(true);
      } else {
        if (name) {
          setViewerName(name);
          setViewerProfileReady(true);
        } else if (anonymous) {
          setViewerProfileReady(true);
        } else {
          setViewerProfileReady(false);
        }
        void refreshViewerName(credential);
      }
      setSignInState("idle");
      void refreshBillingGate();
      // Interactive account sign-in/up only (cold restore never calls commitSession).
      // Frame may be missing for social — still set handoff so empty-home walkthrough arms.
      if (!anonymous) {
        setAuthHandOff({
          from: handOffFrom ?? { x: 0, y: 0, width: 1, height: 1 },
        });
      }
      setSignedIn(true);
    },
    [readSessionUser, refreshBillingGate, refreshViewerName],
  );

  const parseAuthErrorBody = (body: {
    message?: string;
    error?: { message?: string } | string;
  } | null) =>
    (typeof body?.error === "string"
      ? body.error
      : body?.error?.message) ?? body?.message ?? null;

  const requestToken = useCallback(
    async (
      path: "sign-in/email" | "sign-up/email",
      email: string,
      password: string,
      options?: { readonly requireToken?: boolean },
    ): Promise<AuthTokenResult> => {
      const timeout = AbortSignal.timeout(45_000);
      // Carry the guest bearer so better-auth can link chats onto the new
      // account before deleting the anonymous user.
      const guestCredential = getAuthCookie();
      // Do not set Origin here: iOS URLSession strips/replaces it with "null".
      // Production stamps the canonical app origin in /api/auth before CSRF.
      const response = await fetch(`${AGENT_URL}/api/auth/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(guestCredential
            ? { authorization: `Bearer ${guestCredential}` }
            : {}),
        },
        body: JSON.stringify({ email, password, name: email.split("@")[0] }),
        signal: timeout,
      });
      const body = (await response.json().catch(() => null)) as {
        token?: string;
        user?: unknown;
        message?: string;
        error?: { message?: string } | string;
      } | null;
      // RN fetch cannot read Set-Cookie (iOS strips it from the header map),
      // so the credential comes from the response body via better-auth's
      // bearer plugin on the server.
      const credential = body?.token ?? null;

      if (!response.ok || (options?.requireToken !== false && !credential)) {
        const detail =
          parseAuthErrorBody(body) ??
          (body ? JSON.stringify(body).slice(0, 160) : "");
        throw new Error(
          detail ||
            `${path.startsWith("sign-up") ? "Sign-up" : "Sign-in"} failed (${response.status}).`,
        );
      }

      return {
        credential,
        userId: idFromAuthUser(body?.user),
        name: nameFromAuthUser(body?.user),
        image: imageFromAuthUser(body?.user),
        isAnonymous: isAnonymousFromUser(body?.user),
      };
    },
    [],
  );

  const requestSocialToken = useCallback(
    async (params: {
      readonly provider: "google" | "apple";
      readonly idToken: string;
      readonly nonce?: string;
      readonly accessToken?: string;
    }): Promise<AuthTokenResult & { readonly email: string | null }> => {
      const timeout = AbortSignal.timeout(45_000);
      const guestCredential = getAuthCookie();
      const response = await fetch(`${AGENT_URL}/api/auth/sign-in/social`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(guestCredential
            ? { authorization: `Bearer ${guestCredential}` }
            : {}),
        },
        body: JSON.stringify({
          provider: params.provider,
          idToken: {
            token: params.idToken,
            ...(params.nonce ? { nonce: params.nonce } : {}),
            ...(params.accessToken
              ? { accessToken: params.accessToken }
              : {}),
          },
        }),
        signal: timeout,
      });
      const body = (await response.json().catch(() => null)) as {
        token?: string;
        user?: unknown;
        message?: string;
        error?: { message?: string } | string;
      } | null;
      const credential = body?.token ?? null;
      if (!response.ok || !credential) {
        const detail =
          parseAuthErrorBody(body) ??
          (body ? JSON.stringify(body).slice(0, 160) : "");
        throw new Error(
          detail || `Social sign-in failed (${response.status}).`,
        );
      }
      const user = body?.user;
      const emailFromUser =
        user && typeof user === "object" && typeof (user as { email?: unknown }).email === "string"
          ? ((user as { email: string }).email)
          : null;
      return {
        credential,
        userId: idFromAuthUser(user),
        name: nameFromAuthUser(user),
        image: imageFromAuthUser(user),
        isAnonymous: isAnonymousFromUser(user),
        email: emailFromUser,
      };
    },
    [],
  );

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      handOffFrom?: AuthCtaFrame | null,
    ) => {
      setSignInState("signing-in");
      setSignInError(null);

      try {
        const result = await requestToken("sign-in/email", email, password);
        if (!result.credential) {
          throw new Error("Sign-in failed.");
        }
        await commitSession(
          result.credential,
          email,
          handOffFrom,
          result.name,
          false,
          result.image,
          result.userId,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        const normalized = message.toLowerCase();
        if (normalized.includes("email") && normalized.includes("verif")) {
          setPendingVerificationEmail(email.trim().toLowerCase());
          setSignInState("awaiting-verification");
          setSignInError(null);
          return;
        }
        setSignInState("error");
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can't reach Pearl. Check your connection and try again."
            : message,
        );
      }
    },
    [commitSession, requestToken],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      _handOffFrom?: AuthCtaFrame | null,
    ) => {
      setSignInState("signing-in");
      setSignInError(null);

      try {
        await requestToken(
          "sign-up/email",
          email,
          password,
          { requireToken: false },
        );
        setPendingVerificationEmail(email.trim().toLowerCase());
        setSignInState("awaiting-verification");
        captureMobileEvent("email_verification_sent", {
          source: "sign_up",
        });
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setSignInState("error");
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can't reach Pearl. Check your connection and try again."
            : message,
        );
      }
    },
    [requestToken],
  );

  const resendVerificationEmail = useCallback(
    async (email?: string): Promise<boolean> => {
      const target = (email ?? pendingVerificationEmail)?.trim().toLowerCase();
      if (!target) return false;
      setSignInError(null);
      try {
        const response = await fetch(
          `${AGENT_URL}/api/auth/send-verification-email`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: target }),
            signal: AbortSignal.timeout(45_000),
          },
        );
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            message?: string;
            error?: { message?: string } | string;
          } | null;
          throw new Error(
            parseAuthErrorBody(body) ?? "Couldn’t resend the verification email.",
          );
        }
        setPendingVerificationEmail(target);
        setSignInState("awaiting-verification");
        captureMobileEvent("email_verification_sent", {
          source: "resend",
        });
        return true;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can’t reach Pearl. Check your connection and try again."
            : message,
        );
        setSignInState("error");
        return false;
      }
    },
    [pendingVerificationEmail],
  );

  const verifyEmailToken = useCallback(
    async (token: string): Promise<boolean> => {
      const trimmed = token.trim();
      if (!trimmed) {
        setSignInError("This verification link is missing its token.");
        setSignInState("error");
        return false;
      }
      setSignInState("signing-in");
      setSignInError(null);
      try {
        const response = await fetch(
          `${AGENT_URL}/api/auth/verify-email?token=${encodeURIComponent(trimmed)}`,
          {
            method: "GET",
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(45_000),
          },
        );
        const body = (await response.json().catch(() => null)) as {
          status?: boolean;
          message?: string;
          error?: { message?: string } | string;
        } | null;
        const credential = response.headers.get("set-auth-token");
        if (!response.ok || !credential) {
          throw new Error(
            parseAuthErrorBody(body) ??
              "This verification link is invalid or has expired.",
          );
        }
        const user = await readSessionUser(credential);
        const email =
          emailFromAuthUser(user) ?? pendingVerificationEmail ?? "verified-user";
        setPendingVerificationEmail(null);
        await commitSession(
          credential,
          email,
          null,
          nameFromAuthUser(user),
          false,
          imageFromAuthUser(user),
          idFromAuthUser(user),
        );
        captureMobileEvent("email_verified", { source: "email_link" });
        return true;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can’t reach Pearl. Check your connection and try again."
            : message,
        );
        setSignInState("error");
        return false;
      }
    },
    [
      commitSession,
      pendingVerificationEmail,
      readSessionUser,
    ],
  );

  const verifyEmailCode = useCallback(
    async (email: string, code: string): Promise<boolean> => {
      setSignInState("signing-in");
      setSignInError(null);
      try {
        const response = await fetch(
          `${AGENT_URL}/api/e2e/email-verification`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              email: email.trim().toLowerCase(),
              code: code.trim(),
            }),
            signal: AbortSignal.timeout(45_000),
          },
        );
        const body = (await response.json().catch(() => null)) as {
          token?: string;
          error?: string;
        } | null;
        if (!response.ok || !body?.token) {
          throw new Error(body?.error ?? "Could not verify that demo code.");
        }
        return await verifyEmailToken(body.token);
      } catch (cause) {
        setSignInError(
          cause instanceof Error ? cause.message : "Could not verify that demo code.",
        );
        setSignInState("error");
        return false;
      }
    },
    [verifyEmailToken],
  );

  const clearPendingVerification = useCallback(() => {
    setPendingVerificationEmail(null);
    setSignInError(null);
    setSignInState("idle");
  }, []);

  const signInWithGoogle = useCallback(
    async (handOffFrom?: AuthCtaFrame | null) => {
      setSignInState("signing-in");
      setSignInError(null);
      try {
        const id = await requestGoogleIdToken();
        const result = await requestSocialToken({
          provider: "google",
          idToken: id.token,
          accessToken: id.accessToken,
        });
        if (!result.credential) {
          throw new Error("Google sign-in failed.");
        }
        await commitSession(
          result.credential,
          result.email ?? id.email ?? "google-user",
          handOffFrom,
          result.name ?? id.name,
          false,
          result.image,
          result.userId,
        );
      } catch (cause) {
        setSignInState("error");
        const message = describeGoogleSignInError(cause);
        if (message.toLowerCase().includes("cancel")) {
          setSignInState("idle");
          setSignInError(null);
          return;
        }
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can't reach Pearl. Check your connection and try again."
            : message,
        );
      }
    },
    [commitSession, requestSocialToken],
  );

  const signInWithApple = useCallback(
    async (handOffFrom?: AuthCtaFrame | null) => {
      setSignInState("signing-in");
      setSignInError(null);
      try {
        const id = await requestAppleIdToken();
        const result = await requestSocialToken({
          provider: "apple",
          idToken: id.token,
          nonce: id.nonce,
        });
        if (!result.credential) {
          throw new Error("Apple sign-in failed.");
        }
        await commitSession(
          result.credential,
          result.email ?? id.email ?? "apple-user",
          handOffFrom,
          result.name ?? id.name,
          false,
          result.image,
          result.userId,
        );
        // Best-effort: store Apple refresh token for revoke-on-delete.
        if (id.authorizationCode) {
          void fetch(`${AGENT_URL}/api/auth/apple-authorization-code`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${result.credential}`,
            },
            body: JSON.stringify({
              authorizationCode: id.authorizationCode,
            }),
          }).catch(() => {});
        }
      } catch (cause) {
        setSignInState("error");
        const message = describeAppleSignInError(cause);
        if (message.toLowerCase().includes("cancel")) {
          setSignInState("idle");
          setSignInError(null);
          return;
        }
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can't reach Pearl. Check your connection and try again."
            : message,
        );
      }
    },
    [commitSession, requestSocialToken],
  );

  const checkEmailExists = useCallback(async (email: string) => {
    try {
      const timeout = AbortSignal.timeout(15_000);
      const response = await fetch(`${AGENT_URL}/api/auth/email-status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
        signal: timeout,
      });
      if (!response.ok) return null;
      const body = (await response.json().catch(() => null)) as {
        exists?: unknown;
      } | null;
      return typeof body?.exists === "boolean" ? body.exists : null;
    } catch {
      return null;
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    setSignInState("signing-in");
    setSignInError(null);
    try {
      const timeout = AbortSignal.timeout(45_000);
      const redirectTo = `${AGENT_URL.replace(/\/$/, "")}/reset-password`;
      const response = await fetch(
        `${AGENT_URL}/api/auth/request-password-reset`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, redirectTo }),
          signal: timeout,
        },
      );
      const body = (await response.json().catch(() => null)) as {
        message?: string;
        error?: { message?: string } | string;
      } | null;
      if (!response.ok) {
        const detail =
          (typeof body?.error === "string"
            ? body.error
            : body?.error?.message) ??
          body?.message ??
          `Reset failed (${response.status}).`;
        throw new Error(detail);
      }
      setSignInState("idle");
      return true;
    } catch (cause) {
      setSignInState("error");
      const message = cause instanceof Error ? cause.message : String(cause);
      setSignInError(
        message.toLowerCase().includes("abort")
          ? "Can't reach Pearl. Check your connection and try again."
          : message,
      );
      return false;
    }
  }, []);

  const resetPassword = useCallback(
    async (token: string, newPassword: string) => {
      setSignInState("signing-in");
      setSignInError(null);
      try {
        const timeout = AbortSignal.timeout(45_000);
        const response = await fetch(`${AGENT_URL}/api/auth/reset-password`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, newPassword }),
          signal: timeout,
        });
        const body = (await response.json().catch(() => null)) as {
          message?: string;
          error?: { message?: string } | string;
        } | null;
        if (!response.ok) {
          const detail =
            (typeof body?.error === "string"
              ? body.error
              : body?.error?.message) ??
            body?.message ??
            `Reset failed (${response.status}).`;
          throw new Error(detail);
        }
        setSignInState("idle");
      } catch (cause) {
        setSignInState("error");
        const message = cause instanceof Error ? cause.message : String(cause);
        setSignInError(
          message.toLowerCase().includes("abort")
            ? "Can't reach Pearl. Check your connection and try again."
            : message,
        );
        throw cause;
      }
    },
    [],
  );

  const completeAuthHandOff = useCallback(() => {
    setAuthHandOff(null);
  }, []);

  const markBillingReady = useCallback(() => {
    billingGeneration.current++;
    setBillingReady(true);
  }, []);

  const replaceAccountSession = useCallback(
    async (
      credential: string,
      account: {
        readonly id: string;
        readonly email: string;
        readonly name: string | null;
        readonly image: string | null;
      },
      shareAcrossApps: boolean,
    ) => {
      billingGeneration.current++;
      const previousCredential = getAuthCookie();
      void unregisterForPushNotifications(previousCredential);
      resetPostHogUser();
      setRemoteAgentSelection(null);
      setConnectedAgentsCache([]);
      setEphemeralMode(false);
      setPendingSeedMessage("");
      setPendingQuoteScroll(null);
      if (shareAcrossApps) {
        await exitPinnedChatsDemoScope();
      } else {
        enterPinnedChatsDemoScope();
      }
      setAuthCookie(null);
      setMediaCacheAccountScope(null);
      lockStore();
      await wipeLocalAccountData(clearMediaDiskCache);
      await saveSession(
        credential,
        account.email,
        account.id,
        AGENT_URL,
        { shareAcrossApps },
      );
      setAuthCookie(credential);
      setViewerId(account.id);
      setViewerEmail(account.email);
      setViewerName(account.name);
      setViewerImage(account.image);
      setViewerProfileReady(true);
      setIsAnonymous(false);
      setNeedsSignup(false);
      setAuthHandOff(null);
      setSignInState("idle");
      setSignInError(null);
      setPendingVerificationEmail(null);
      setSignedIn(true);
      identifyPostHogUser(account.id);
      void refreshBillingGate();
    },
    [refreshBillingGate],
  );

  const switchToDemoProfile = useCallback(
    async (profileId: string) => {
      const result = await requestDemoProfileSwitch(profileId);
      const viewing = {
        profile: result.profile,
        returnToken: result.returnToken,
        expiresAt: result.expiresAt,
      } satisfies DemoViewingState;
      await saveDemoViewingState(viewing);
      await replaceAccountSession(result.sessionToken, result.user, false);
      setDemoViewing(viewing);
      captureMobileEvent("demo_profile_switched", {
        profile_id: result.profile.id,
      });
    },
    [replaceAccountSession],
  );

  const returnFromDemoProfile = useCallback(async () => {
    if (!demoViewing) throw new Error("No demo profile is active.");
    const result = await requestDemoProfileReturn(demoViewing.returnToken);
    await replaceAccountSession(result.sessionToken, result.user, true);
    await clearDemoViewingState();
    setDemoViewing(null);
    captureMobileEvent("demo_profile_returned", {
      profile_id: demoViewing.profile.id,
    });
  }, [demoViewing, replaceAccountSession]);

  const endSession = useCallback((explicit: boolean) => {
    billingGeneration.current++;
    const credential = getAuthCookie();
    if (explicit && credential) {
      // Best-effort server-side session revocation before clearing local tokens.
      void fetch(`${AGENT_URL}/api/auth/sign-out`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${credential}`,
        },
        body: "{}",
      }).catch(() => {});
    }
    void unregisterForPushNotifications(credential);
    void clearAppIconBadge();
    setAuthCookie(null);
    setMediaCacheAccountScope(null);
    void clearSession();
    void clearDemoViewingState();
    resetPinnedChatsSession();
    setRemoteAgentSelection(null);
    setConnectedAgentsCache([]);
    setEphemeralMode(false);
    setPendingSeedMessage("");
    setPendingQuoteScroll(null);
    const scope = currentStore()?.scope;
    lockStore();
    if (explicit && scope) eraseStore(scope);
    void wipeLocalAccountData(clearMediaDiskCache);
    setViewerId(null);
    setViewerEmail(null);
    setViewerName(null);
    setViewerImage(null);
    setViewerProfileReady(true);
    setIsAnonymous(false);
    setNeedsSignup(false);
    setAuthHandOff(null);
    setSignInState("idle");
    setSignInError(null);
    setPendingVerificationEmail(null);
    setDemoViewing(null);
    setBillingReady(true);
    setSignedIn(false);
    if (explicit) captureMobileEvent("user_signed_out");
    resetPostHogUser();
  }, []);
  const signOut = useCallback(() => endSession(true), [endSession]);
  useEffect(() => onSessionInvalid(() => endSession(false)), [endSession]);

  const value = useMemo(
    () => ({
      signedIn,
      viewerId,
      isAnonymous,
      needsSignup,
      viewerEmail,
      viewerName,
      viewerImage,
      viewerProfileReady,
      restoring,
      billingReady,
      authHandOff,
      signInState,
      signInError,
      pendingVerificationEmail,
      signIn,
      signUp,
      resendVerificationEmail,
      verifyEmailToken,
      verifyEmailCode,
      clearPendingVerification,
      signInWithGoogle,
      signInWithApple,
      requestPasswordReset,
      resetPassword,
      checkEmailExists,
      refreshGuestGate,
      completeAuthHandOff,
      markBillingReady,
      setViewerName,
      setViewerImage,
      setViewerEmail,
      demoViewing,
      switchToDemoProfile,
      returnFromDemoProfile,
      signOut,
    }),
    [
      signedIn,
      viewerId,
      isAnonymous,
      needsSignup,
      viewerEmail,
      viewerName,
      viewerImage,
      viewerProfileReady,
      restoring,
      billingReady,
      authHandOff,
      signInState,
      signInError,
      pendingVerificationEmail,
      signIn,
      signUp,
      resendVerificationEmail,
      verifyEmailToken,
      verifyEmailCode,
      clearPendingVerification,
      signInWithGoogle,
      signInWithApple,
      requestPasswordReset,
      resetPassword,
      checkEmailExists,
      refreshGuestGate,
      completeAuthHandOff,
      markBillingReady,
      demoViewing,
      switchToDemoProfile,
      returnFromDemoProfile,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }

  return context;
}
