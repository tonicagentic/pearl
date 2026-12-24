import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { anonymous, bearer } from "better-auth/plugins";
import { generateAppleClientSecret } from "@/lib/auth/apple-client-secret";
import { demoSwitcherPlugin } from "@/lib/auth/demo-switcher-plugin";
import { reassignAnonymousUserData } from "@/lib/auth/link-anonymous-user";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/auth/password-policy";
import { getAppUrlHost, getEffectiveAppUrl } from "@/lib/auth-url";
import { db } from "@/lib/db/client";
import {
  sendPasswordResetEmail,
  sendVerificationLinkEmail,
} from "@/lib/email/resend";

/** Dev-only: phone → Mac LAN IP:3000 must be an allowed better-auth host. */
function localLanAgentHosts(): string[] {
  if (process.env.NODE_ENV === "production") return [];
  try {
    const hosts: string[] = [];
    for (const addrs of Object.values(networkInterfaces())) {
      for (const addr of addrs ?? []) {
        if (addr.family === "IPv4" && !addr.internal) {
          hosts.push(`${addr.address}:3000`, `${addr.address}:3001`);
        }
      }
    }
    return hosts;
  } catch {
    return [];
  }
}

const vercelClientId = process.env.NEXT_PUBLIC_VERCEL_APP_CLIENT_ID?.trim() ?? "";
const vercelClientSecret = process.env.VERCEL_APP_CLIENT_SECRET?.trim() ?? "";
const betterAuthSecret = process.env.BETTER_AUTH_SECRET?.trim();
if (process.env.NODE_ENV === "production" && !betterAuthSecret) {
  throw new Error(
    "BETTER_AUTH_SECRET must be configured in production.",
  );
}
const vercelProviderConfigured = Boolean(
  betterAuthSecret && vercelClientId && vercelClientSecret,
);

const googleWebClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
const googleIosClientId = process.env.GOOGLE_IOS_CLIENT_ID?.trim() ?? "";
const googleAndroidClientId = process.env.GOOGLE_ANDROID_CLIENT_ID?.trim() ?? "";
const googleProviderConfigured = Boolean(googleWebClientId && googleClientSecret);

const appleServiceClientId = process.env.APPLE_CLIENT_ID?.trim() ?? "";
const appleTeamId = process.env.APPLE_TEAM_ID?.trim() ?? "";
const appleKeyId = process.env.APPLE_KEY_ID?.trim() ?? "";
const applePrivateKey = process.env.APPLE_PRIVATE_KEY?.trim() ?? "";
const appleBundleId =
  process.env.APPLE_APP_BUNDLE_IDENTIFIER?.trim() || "com.tonicagentic.pearl";
const appleProviderConfigured = Boolean(
  appleServiceClientId && appleTeamId && appleKeyId && applePrivateKey,
);

const authBaseUrl = getEffectiveAppUrl();
const authProtocol = new URL(authBaseUrl).protocol === "https:" ? "https" : "http";
const verificationReturnUrl =
  process.env.PEARL_EMAIL_VERIFY_URL?.trim() ||
  (process.env.NODE_ENV === "production"
    ? "https://pearl.diy/verify-email"
    : "pearl://verify-email");

function mobileVerificationUrl(token: string): string {
  const url = new URL(verificationReturnUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

// Local-device testing (the phone on the LAN, Expo Go) signs in from origins
// like http://192.168.0.250:3000 (or the Metro dev-server origin on :8081).
// better-auth's origin check rejects anything not in trustedOrigins, so
// development additionally trusts private-LAN http origins on any port; the
// wildcard list never applies to production (NODE_ENV gate).
//
// Production also trusts the canonical app origin so the native phone app can
// send Origin: <EXPO_PUBLIC_AGENT_URL> on auth calls (native fetch has none).
const productionTrustedOrigins = [
  authBaseUrl,
  process.env.BETTER_AUTH_URL?.trim()
    ? `https://${getAppUrlHost(process.env.BETTER_AUTH_URL)}`
    : null,
  "https://pearl.diy",
  "https://my-agent-pi-eight.vercel.app",
  "https://pearl.tonicagentic.com",
  // Required for Sign in with Apple web + native flows.
  "https://appleid.apple.com",
  // Companion apps (shared account)
  process.env.FINANCE_APP_URL?.trim() || null,
  "pearlmoney://",
  "pearlmoney://*",
  "pearltasks://",
  "pearltasks://*",
  "pearlbody://",
  "pearlbody://*",
  "pearl://",
  "pearl://*",
].filter((origin, index, list): origin is string => {
  if (!origin) return false;
  // Custom schemes are not valid URL origins; keep them as-is.
  if (origin.includes("://") && !/^https?:\/\//i.test(origin)) {
    return list.indexOf(origin) === index;
  }
  try {
    const normalized = new URL(origin).origin;
    return list.findIndex((entry) => {
      try {
        return entry != null && new URL(entry).origin === normalized;
      } catch {
        return false;
      }
    }) === index;
  } catch {
    return false;
  }
});

const trustedOrigins =
  process.env.NODE_ENV === "production"
    ? productionTrustedOrigins
    : [
        "http://localhost:*",
        "http://127.0.0.1:*",
        // Portless stable local URL (http://pearl.localhost).
        "http://pearl.localhost",
        "http://*.localhost",
        "http://10.*:*",
        "http://172.16.*:*",
        "http://172.17.*:*",
        "http://172.18.*:*",
        "http://172.19.*:*",
        "http://172.20.*:*",
        "http://172.21.*:*",
        "http://172.22.*:*",
        "http://172.23.*:*",
        "http://172.24.*:*",
        "http://172.25.*:*",
        "http://172.26.*:*",
        "http://172.27.*:*",
        "http://172.28.*:*",
        "http://172.29.*:*",
        "http://172.30.*:*",
        "http://172.31.*:*",
        "http://192.168.*:*",
        "pearlmoney://",
        "pearlmoney://*",
        "pearltasks://",
        "pearltasks://*",
        "pearlbody://",
        "pearlbody://*",
        "exp://",
        "exp://**",
      ];
const allowedHosts = [
  "localhost:3000",
  "localhost:3001",
  "127.0.0.1:3000",
  "127.0.0.1:3001",
  // Portless proxy host (no port in the browser URL).
  "pearl.localhost",
  "*.localhost",
  ...localLanAgentHosts(),
  "pearl.diy",
  "pearl.tonicagentic.com",
  "my-agent-pi-eight.vercel.app",
  getAppUrlHost(process.env.BETTER_AUTH_URL),
  getAppUrlHost(process.env.VERCEL_PROJECT_PRODUCTION_URL),
  getAppUrlHost(process.env.VERCEL_URL),
].filter((host): host is string => Boolean(host));

const trustedSocialProviders = [
  vercelProviderConfigured ? ("vercel" as const) : null,
  googleProviderConfigured ? ("google" as const) : null,
  appleProviderConfigured ? ("apple" as const) : null,
].filter((provider): provider is "vercel" | "google" | "apple" =>
  Boolean(provider),
);

const googleClientIds = [
  googleWebClientId,
  googleIosClientId,
  googleAndroidClientId,
].filter(Boolean);

export const auth = betterAuth({
  baseURL: {
    allowedHosts,
    fallback: authBaseUrl,
    protocol: authProtocol,
  },
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      trustedProviders: trustedSocialProviders,
      allowDifferentEmails: true,
      // Require local email verification before implicitly linking a social
      // identity to an existing email+password account (blocks pre-hijacking).
      requireLocalEmailVerified: true,
    },
  },
  secret: betterAuthSecret ?? "eve-chat-template-dev-only-secret",
  trustedOrigins,
  // Native clients (iOS URLSession via expo/fetch) send Origin: null, which
  // better-auth rejects with MISSING_OR_NULL_ORIGIN. Disabled outside
  // production only: the check protects browser sessions. Production keeps
  // CSRF; /api/auth stamps the canonical origin for opaque native requests
  // (see lib/auth-native-origin.ts) so they match trustedOrigins above.
  advanced: {
    disableCSRFCheck: process.env.NODE_ENV !== "production",
    database: {
      generateId: () => randomUUID(),
    },
  },
  databaseHooks: {
    user: {
      create: {
        after: async (createdUser) => {
          const { emitLifecycleEvent } = await import("@/lib/email/lifecycle");
          void emitLifecycleEvent({
            event: "user.created",
            userId: createdUser.id,
            email: createdUser.email,
            name: createdUser.name,
            isAnonymous: createdUser.isAnonymous === true,
          }).catch((error) => {
            console.error("[auth] failed to enroll lifecycle email", error);
          });
        },
      },
      update: {
        after: async (updatedUser, context) => {
          if (!context?.path.includes("change-email")) return;
          const { sendUserAlert } = await import("@/lib/email/alerts");
          void sendUserAlert({
            userId: updatedUser.id,
            eventKey: `email-changed:${updatedUser.id}:${updatedUser.email}`,
            template: "account.email-changed",
            variables: {
              newEmail: updatedUser.email,
              securityUrl: "https://pearl.diy/settings/account",
            },
          }).catch((error) => {
            console.error("[auth] email-change alert failed", error);
          });
        },
      },
    },
    account: {
      create: {
        after: async (createdAccount) => {
          if (createdAccount.providerId === "credential") return;
          const { sendUserAlert } = await import("@/lib/email/alerts");
          void sendUserAlert({
            userId: createdAccount.userId,
            eventKey: `provider-linked:${createdAccount.id}`,
            template: "account.signin-method-changed",
            variables: {
              provider: createdAccount.providerId,
              action: "linked",
              securityUrl: "https://pearl.diy/settings/account",
            },
          }).catch((error) => {
            console.error("[auth] provider-link alert failed", error);
          });
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: false,
    requireEmailVerification: true,
    autoSignIn: false,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
    // Fire-and-forget so timing attacks cannot infer whether the email exists;
    // Better Auth already runs this via runInBackgroundOrAwait.
    sendResetPassword: async ({ user, url }) => {
      // Local Maestro fixtures capture the raw token before email send.
      const { captureE2eResetUrl, e2eHelpersEnabled } = await import(
        "@/lib/e2e/helpers"
      );
      if (e2eHelpersEnabled()) {
        captureE2eResetUrl({ email: user.email, url });
      }
      void sendPasswordResetEmail({ to: user.email, url }).catch((error) => {
        console.error("[auth] failed to send password reset email", error);
      });
    },
  },
  user: {
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: false,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        void sendVerificationLinkEmail({
          to: user.email,
          url,
          subject: `Confirm email change to ${newEmail}`,
        }).catch((error) => {
          console.error("[auth] failed to send change-email confirmation", error);
        });
      },
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, token }) => {
      const {
        captureE2eEmailVerification,
        demoEmailVerificationEnabled,
      } = await import("@/lib/e2e/helpers");
      if (demoEmailVerificationEnabled()) {
        captureE2eEmailVerification({ email: user.email, token });
      }
      void sendVerificationLinkEmail({
        to: user.email,
        url: mobileVerificationUrl(token),
        subject: "Verify your Pearl email",
      }).catch((error) => {
        console.error("[auth] failed to send verification email", error);
      });
    },
  },
  onAPIError: {
    errorURL: "/auth/error",
  },
  socialProviders: {
    ...(vercelProviderConfigured
      ? {
          vercel: {
            clientId: vercelClientId,
            clientSecret: vercelClientSecret,
            overrideUserInfoOnSignIn: true,
            scope: ["openid", "email", "profile"],
          },
        }
      : {}),
    ...(googleProviderConfigured
      ? {
          google: {
            clientId:
              googleClientIds.length > 1
                ? googleClientIds
                : googleWebClientId,
            clientSecret: googleClientSecret,
            prompt: "select_account" as const,
          },
        }
      : {}),
    ...(appleProviderConfigured
      ? {
          apple: async () => ({
            clientId: [appleServiceClientId, appleBundleId],
            clientSecret: await generateAppleClientSecret({
              clientId: appleServiceClientId,
              teamId: appleTeamId,
              keyId: appleKeyId,
              privateKey: applePrivateKey,
            }),
            appBundleIdentifier: appleBundleId,
          }),
        }
      : {}),
  },
  plugins: [
    demoSwitcherPlugin(),
    anonymous({
      emailDomainName: "anonymous.pearl.local",
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        await reassignAnonymousUserData({
          fromUserId: anonymousUser.user.id,
          toUserId: newUser.user.id,
        });
        const { emitLifecycleEvent } = await import("@/lib/email/lifecycle");
        void emitLifecycleEvent({
          event: "user.created",
          userId: newUser.user.id,
          email: newUser.user.email,
          name: newUser.user.name,
          isAnonymous: false,
        }).catch((error) => {
          console.error("[auth] failed to enroll linked lifecycle email", error);
        });
      },
    }),
    bearer(),
    nextCookies(),
  ],
});
