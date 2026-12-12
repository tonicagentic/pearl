import { useCallback, useEffect, useState } from "react";
import { Alert, Platform, Share, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { router, useFocusEffect } from "expo-router";

// RN form (not SwiftUI Host): Maestro can type into secure fields and press
// Delete reliably.
import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsSection,
  SettingsSecureField,
} from "@/components/ui/settings-form";
import { SettingsEditSheet } from "@/components/settings/settings-edit-sheet";
import { LoadingCenter } from "@/components/ui/loading-center";
import { SettingsRow } from "@/components/ui/settings-row";
import { useAuth } from "@/src/auth";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import { sessionInvalid } from "@/src/session-store";
import {
  describeAppleSignInError,
  describeGoogleSignInError,
  isAppleSignInAvailable,
  isGoogleSignInAvailable,
  requestAppleIdToken,
  requestGoogleIdToken,
} from "@/src/social-auth";

type LinkedProviderDto = {
  readonly id: string;
  readonly providerId: string;
  readonly accountId: string;
  readonly createdAt: string;
};

type AccountProvidersResponse = {
  readonly hasPassword: boolean;
  readonly providers: readonly LinkedProviderDto[];
  readonly configured: {
    readonly google: boolean;
    readonly apple: boolean;
  };
};

/**
 * Account settings: better-auth name, email, password (change or initial set),
 * linked OAuth sign-in providers (Google / Apple), ZIP data export, and
 * account deletion (cancels active Stripe subscriptions automatically).
 */
export function AccountScreen() {
  const {
    viewerEmail,
    viewerName,
    setViewerName,
    setViewerEmail,
    signOut,
  } = useAuth();
  const [name, setName] = useState(viewerName ?? "");
  const [nameDraft, setNameDraft] = useState(viewerName ?? "");
  const [nameReady, setNameReady] = useState(Boolean(viewerName));
  const [nameSheetOpen, setNameSheetOpen] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameHint, setNameHint] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [emailDraft, setEmailDraft] = useState(viewerEmail ?? "");
  const [emailSheetOpen, setEmailSheetOpen] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailHint, setEmailHint] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordHint, setPasswordHint] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [providersState, setProvidersState] =
    useState<AccountProvidersResponse | null>(null);
  const [providerBusy, setProviderBusy] = useState<string | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [providerHint, setProviderHint] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const googleAvailable = isGoogleSignInAvailable();

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (viewerName != null) {
      setName(viewerName);
      setNameDraft(viewerName);
      setNameReady(true);
    }
  }, [viewerName]);

  useEffect(() => {
    if (viewerEmail != null) {
      setEmailDraft(viewerEmail);
    }
  }, [viewerEmail]);

  useEffect(() => {
    if (nameReady || !viewerEmail) return;
    const fallback = viewerEmail.split("@")[0] || "";
    setName((current) => current || fallback);
    setNameDraft((current) => current || fallback);
    setNameReady(true);
  }, [nameReady, viewerEmail]);

  useEffect(() => {
    let cancelled = false;
    void isAppleSignInAvailable().then((ok) => {
      if (!cancelled) setAppleAvailable(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadProviders = useCallback(async () => {
    try {
      const credential = getAuthCookie();
      const response = await fetch(`${AGENT_URL}/api/account/providers`, {
        headers: credential
          ? { authorization: `Bearer ${credential}` }
          : undefined,
      });
      if (response.status === 401) {
        sessionInvalid();
        return;
      }
      if (!response.ok) return;
      const data = (await response.json()) as AccountProvidersResponse;
      setProvidersState(data);
    } catch {
      // Non-fatal: keep defaults.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadProviders();
    }, [loadProviders]),
  );

  const hasPassword = providersState?.hasPassword ?? true;
  const googleLink =
    providersState?.providers.find((p) => p.providerId === "google") ?? null;
  const appleLink =
    providersState?.providers.find((p) => p.providerId === "apple") ?? null;

  const onExportData = useCallback(() => {
    if (exportBusy) return;
    setExportBusy(true);
    setExportError(null);
    void (async () => {
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/account/export`, {
          headers: credential
            ? { authorization: `Bearer ${credential}` }
            : undefined,
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(response, "Could not export data."),
          );
        }
        const stamp = new Date().toISOString().slice(0, 10);
        const filename = `pearl-export-${stamp}.zip`;
        const buffer = await response.arrayBuffer();
        const file = new File(Paths.cache, filename);
        file.create({ overwrite: true });
        file.write(new Uint8Array(buffer));
        if (Platform.OS === "ios") {
          await Share.share({ url: file.uri, title: filename });
        } else if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            dialogTitle: filename,
            mimeType: "application/zip",
            UTI: "public.zip-archive",
          });
        } else {
          await Share.share({ url: file.uri, title: filename });
        }
      } catch (cause) {
        setExportError(
          cause instanceof Error ? cause.message : "Could not export data.",
        );
      } finally {
        setExportBusy(false);
      }
    })();
  }, [exportBusy]);

  const openNameSheet = useCallback(() => {
    setNameDraft(name);
    setNameError(null);
    setNameHint(null);
    setNameSheetOpen(true);
  }, [name]);

  const openEmailSheet = useCallback(() => {
    setEmailDraft(viewerEmail ?? "");
    setEmailError(null);
    setEmailHint(null);
    setEmailSheetOpen(true);
  }, [viewerEmail]);

  const openPasswordSheet = useCallback(() => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError(null);
    setPasswordHint(null);
    setPasswordSheetOpen(true);
  }, []);

  const onSaveName = useCallback(() => {
    const trimmed = nameDraft.trim();
    if (!trimmed || nameSaving) return;
    setNameSaving(true);
    setNameError(null);
    setNameHint(null);
    void (async () => {
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/auth/update-user`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({ name: trimmed }),
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(response, "Could not save name."),
          );
        }
        setViewerName(trimmed);
        setName(trimmed);
        setNameDraft(trimmed);
        setNameHint("Saved.");
        setNameSheetOpen(false);
      } catch (cause) {
        setNameError(
          cause instanceof Error ? cause.message : "Could not save name.",
        );
      } finally {
        setNameSaving(false);
      }
    })();
  }, [nameDraft, nameSaving, setViewerName]);

  const onSaveEmail = useCallback(() => {
    const trimmed = emailDraft.trim().toLowerCase();
    if (!trimmed || emailSaving) return;
    if (!trimmed.includes("@") || !trimmed.includes(".")) {
      setEmailError("Enter a valid email address.");
      return;
    }
    if (trimmed === (viewerEmail ?? "").trim().toLowerCase()) {
      setEmailSheetOpen(false);
      return;
    }
    setEmailSaving(true);
    setEmailError(null);
    setEmailHint(null);
    void (async () => {
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/auth/change-email`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({ newEmail: trimmed }),
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(response, "Could not update email."),
          );
        }
        setViewerEmail(trimmed);
        setEmailDraft(trimmed);
        setEmailHint("Email updated.");
        setEmailSheetOpen(false);
      } catch (cause) {
        setEmailError(
          cause instanceof Error ? cause.message : "Could not update email.",
        );
      } finally {
        setEmailSaving(false);
      }
    })();
  }, [emailDraft, emailSaving, setViewerEmail, viewerEmail]);

  const onChangePassword = useCallback(() => {
    if (passwordSaving) return;
    setPasswordError(null);
    setPasswordHint(null);
    if (newPassword.length < 8) {
      setPasswordError("Use at least 8 characters for your password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords don’t match.");
      return;
    }
    if (hasPassword && !currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    setPasswordSaving(true);
    void (async () => {
      try {
        const credential = getAuthCookie();
        const response = hasPassword
          ? await fetch(`${AGENT_URL}/api/auth/change-password`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                ...(credential ? { authorization: `Bearer ${credential}` } : {}),
              },
              body: JSON.stringify({
                currentPassword,
                newPassword,
              }),
            })
          : await fetch(`${AGENT_URL}/api/account/providers`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                ...(credential ? { authorization: `Bearer ${credential}` } : {}),
              },
              body: JSON.stringify({
                op: "set-password",
                newPassword,
              }),
            });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(
              response,
              hasPassword
                ? "Could not change password."
                : "Could not set password.",
            ),
          );
        }
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordHint(hasPassword ? "Password updated" : "Password added");
        setPasswordSheetOpen(false);
        await loadProviders();
      } catch (cause) {
        setPasswordError(
          cause instanceof Error
            ? cause.message
            : "Could not update password.",
        );
      } finally {
        setPasswordSaving(false);
      }
    })();
  }, [
    confirmPassword,
    currentPassword,
    hasPassword,
    loadProviders,
    newPassword,
    passwordSaving,
  ]);

  const linkProvider = useCallback(
    async (provider: "google" | "apple") => {
      if (providerBusy) return;
      setProviderBusy(provider);
      setProviderError(null);
      setProviderHint(null);
      try {
        const idToken =
          provider === "google"
            ? await requestGoogleIdToken()
            : await requestAppleIdToken();
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/auth/link-social`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({
            provider,
            idToken: {
              token: idToken.token,
              ...(idToken.nonce ? { nonce: idToken.nonce } : {}),
              ...(idToken.accessToken
                ? { accessToken: idToken.accessToken }
                : {}),
            },
          }),
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(
              response,
              `Could not link ${provider === "google" ? "Google" : "Apple"}.`,
            ),
          );
        }
        if (provider === "apple" && idToken.authorizationCode) {
          void fetch(`${AGENT_URL}/api/auth/apple-authorization-code`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(credential ? { authorization: `Bearer ${credential}` } : {}),
            },
            body: JSON.stringify({ code: idToken.authorizationCode }),
          }).catch(() => {});
        }
        await loadProviders();
        setProviderHint(
          `${provider === "google" ? "Google" : "Apple"} linked.`,
        );
      } catch (cause) {
        const message =
          provider === "google"
            ? describeGoogleSignInError(cause)
            : describeAppleSignInError(cause);
        if (!/cancelled/i.test(message)) {
          setProviderError(message);
        }
      } finally {
        setProviderBusy(null);
      }
    },
    [loadProviders, providerBusy],
  );

  const unlinkProvider = useCallback(
    async (provider: "google" | "apple", accountId: string) => {
      if (providerBusy) return;
      setProviderBusy(provider);
      setProviderError(null);
      setProviderHint(null);
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/account/providers`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({
            op: "unlink",
            providerId: provider,
            accountId,
          }),
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(response, "Could not unlink provider."),
          );
        }
        const data = (await response.json()) as AccountProvidersResponse;
        setProvidersState(data);
        setProviderHint(
          `${provider === "google" ? "Google" : "Apple"} unlinked.`,
        );
      } catch (cause) {
        setProviderError(
          cause instanceof Error
            ? cause.message
            : "Could not unlink provider.",
        );
      } finally {
        setProviderBusy(null);
      }
    },
    [providerBusy],
  );

  const onPressProvider = useCallback(
    (provider: "google" | "apple", link: LinkedProviderDto | null) => {
      if (providerBusy) return;
      const label = provider === "google" ? "Google" : "Apple";
      if (!link) {
        void linkProvider(provider);
        return;
      }
      const run = () => void unlinkProvider(provider, link.accountId);
      const title = `Unlink ${label}?`;
      const body = `You will no longer be able to sign in with ${label} unless you link it again.`;
      if (Platform.OS === "web") {
        if (
          typeof window !== "undefined" &&
          window.confirm(`${title}\n\n${body}`)
        ) {
          run();
        }
        return;
      }
      Alert.alert(title, body, [
        { text: "Cancel", style: "cancel" },
        { text: "Unlink", style: "destructive", onPress: run },
      ]);
    },
    [linkProvider, providerBusy, unlinkProvider],
  );

  const runDeleteAccount = useCallback(async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    try {
      const credential = getAuthCookie();
      // Native fetch has no browser Origin. Do not forge one — the account
      // DELETE route rejects Origin headers that don't match request.url
      // (e.g. 127.0.0.1 vs 0.0.0.0 when the agent listens on all interfaces).
      const response = await fetch(`${AGENT_URL}/api/account`, {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          ...(credential ? { authorization: `Bearer ${credential}` } : {}),
        },
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? `Delete failed (${response.status}).`);
      }
      // Clear session first, then dismiss settings so the sign-in gate is reachable.
      signOut();
      try {
        if (router.canDismiss()) {
          router.dismissAll();
        }
      } catch {
        // Protected redirect still sends us to sign-in.
      }
    } catch (cause) {
      setDeleteBusy(false);
      setDeleteConfirmOpen(false);
      const message =
        cause instanceof Error ? cause.message : "Could not delete account.";
      if (Platform.OS === "web") {
        window.alert(message);
      } else {
        Alert.alert("Could not delete account", message);
      }
    }
  }, [deleteBusy, signOut]);

  const confirmDeleteAccount = useCallback(() => {
    const title = "Delete your Pearl account?";
    const body =
      "This removes your chats, projects, and connection grants and cancels any active Stripe subscription immediately. It cannot be undone. An App Store subscription keeps renewing until you cancel it in Apple ID account settings.";
    if (Platform.OS === "web") {
      if (
        typeof window !== "undefined" &&
        window.confirm(`${title}\n\n${body}`)
      ) {
        void runDeleteAccount();
      }
      return;
    }
    // In-app confirm (not UIKit Alert): SwiftUI SettingsButton → Alert is flaky
    // under Maestro / Host, and the a11y tree often never sees the system sheet.
    setDeleteConfirmOpen(true);
  }, [runDeleteAccount]);

  if (!nameReady) {
    return <LoadingCenter />;
  }

  const showGoogleRow =
    googleLink !== null ||
    (googleAvailable && (providersState?.configured.google ?? true));
  const showAppleRow =
    appleLink !== null ||
    (appleAvailable && (providersState?.configured.apple ?? true));

  return (
    <>
      <SettingsForm>
        <SettingsSection title="Profile">
          <SettingsRow
            label="Name"
            detail={name || "—"}
            onPress={openNameSheet}
            showSeparator
            accessibilityLabel={`Name, ${name || "not set"}`}
          />
          <SettingsRow
            label="Email"
            detail={viewerEmail ?? "—"}
            onPress={openEmailSheet}
            accessibilityLabel={`Email, ${viewerEmail ?? "not set"}`}
          />
        </SettingsSection>

        <SettingsSection title="Security">
          <SettingsRow
            label={hasPassword ? "Change password" : "Set password"}
            detail={hasPassword ? "Password set" : "Not set"}
            onPress={openPasswordSheet}
            accessibilityLabel={
              hasPassword ? "Change password" : "Set password"
            }
          />
        </SettingsSection>

        {showGoogleRow || showAppleRow ? (
          <SettingsSection
            title="Sign-in providers"
            footer="Link Google or Apple so you can sign in with any connected method. Keep at least one sign-in method or a password before unlinking."
          >
            {showGoogleRow ? (
              <SettingsRow
                label="Google"
                detail={
                  providerBusy === "google"
                    ? "Updating…"
                    : googleLink
                      ? "Connected · tap to unlink"
                      : "Not linked · tap to link"
                }
                onPress={() => onPressProvider("google", googleLink)}
                showSeparator={showAppleRow}
              />
            ) : null}
            {showAppleRow ? (
              <SettingsRow
                label="Apple"
                detail={
                  providerBusy === "apple"
                    ? "Updating…"
                    : appleLink
                      ? "Connected · tap to unlink"
                      : "Not linked · tap to link"
                }
                onPress={() => onPressProvider("apple", appleLink)}
              />
            ) : null}
          </SettingsSection>
        ) : null}

        {providerError ? (
          <SettingsFormText tone="destructive">{providerError}</SettingsFormText>
        ) : null}
        {providerHint ? (
          <SettingsFormText tone="secondary">{providerHint}</SettingsFormText>
        ) : null}
        {nameHint ? (
          <SettingsFormText tone="secondary">{nameHint}</SettingsFormText>
        ) : null}
        {emailHint ? (
          <SettingsFormText tone="secondary">{emailHint}</SettingsFormText>
        ) : null}

        <SettingsSection
          title="Data & privacy"
          footer="Downloads a ZIP archive containing your profile, memory, projects, goals, tasks, documents, decrypted wiki, automations, and activity log."
        >
          <SettingsRow
            label={exportBusy ? "Exporting data…" : "Export all data"}
            detail="ZIP archive"
            onPress={onExportData}
            accessibilityLabel="Export all data"
          />
        </SettingsSection>

        {exportError ? (
          <SettingsFormText tone="destructive">{exportError}</SettingsFormText>
        ) : null}

        {passwordHint ? (
          <SettingsFormText
            tone="secondary"
            accessibilityLabel={passwordHint}
            testID="e2e-password-hint"
          >
            {passwordHint}
          </SettingsFormText>
        ) : null}

        {deleteConfirmOpen ? (
          <SettingsSection>
            <View className="gap-3 px-4 py-3">
              <SettingsFormText
                tone="destructive"
                accessibilityLabel="Delete your Pearl account?"
                testID="e2e-delete-account-confirm-title"
              >
                Delete your Pearl account?
              </SettingsFormText>
              <SettingsFormText tone="secondary">
                This removes your chats, projects, and connection grants and
                cancels any active Stripe subscription immediately. It cannot be
                undone. An App Store subscription keeps renewing until you
                cancel it in Apple ID account settings.
              </SettingsFormText>
              <SettingsButton
                testID="e2e-delete-account-cancel"
                label="Cancel"
                onPress={() => {
                  if (deleteBusy) return;
                  setDeleteConfirmOpen(false);
                }}
              />
              <SettingsButton
                testID="e2e-delete-account-confirm"
                destructive
                disabled={deleteBusy}
                label={deleteBusy ? "Deleting…" : "Delete account"}
                onPress={() => void runDeleteAccount()}
              />
            </View>
          </SettingsSection>
        ) : (
          <SettingsSection>
            <SettingsRow
              testID="e2e-delete-account"
              label="Delete account"
              labelDestructive
              onPress={confirmDeleteAccount}
            />
          </SettingsSection>
        )}
      </SettingsForm>

      <SettingsEditSheet
        open={nameSheetOpen}
        onClose={() => setNameSheetOpen(false)}
        title="Edit name"
        footer={
          <SettingsButton
            disabled={nameSaving || !nameDraft.trim()}
            label={nameSaving ? "Saving…" : "Save name"}
            onPress={onSaveName}
          />
        }
      >
        <SettingsSection>
          <SettingsField
            label="Display name"
            onChangeText={(value) => {
              setNameDraft(value);
              setNameHint(null);
              setNameError(null);
            }}
            value={nameDraft}
          />
        </SettingsSection>
        {nameError ? (
          <SettingsFormText tone="destructive">{nameError}</SettingsFormText>
        ) : null}
      </SettingsEditSheet>

      <SettingsEditSheet
        open={emailSheetOpen}
        onClose={() => setEmailSheetOpen(false)}
        title="Update email"
        footer={
          <SettingsButton
            disabled={emailSaving || !emailDraft.trim()}
            label={emailSaving ? "Saving…" : "Update email"}
            onPress={onSaveEmail}
          />
        }
      >
        <SettingsSection>
          <SettingsField
            label="Email address"
            placeholder="you@example.com"
            onChangeText={(value) => {
              setEmailDraft(value);
              setEmailHint(null);
              setEmailError(null);
            }}
            value={emailDraft}
          />
        </SettingsSection>
        {emailError ? (
          <SettingsFormText tone="destructive">{emailError}</SettingsFormText>
        ) : null}
      </SettingsEditSheet>

      <SettingsEditSheet
        open={passwordSheetOpen}
        onClose={() => setPasswordSheetOpen(false)}
        title={hasPassword ? "Change password" : "Set password"}
        footer={
          <SettingsButton
            testID="e2e-change-password-submit"
            disabled={passwordSaving}
            label={
              passwordSaving
                ? "Updating…"
                : hasPassword
                  ? "Update password"
                  : "Set password"
            }
            onPress={onChangePassword}
          />
        }
      >
        <SettingsSection>
          {hasPassword ? (
            <SettingsSecureField
              testID="e2e-current-password"
              label="Current password"
              onChangeText={(value) => {
                setCurrentPassword(value);
                setPasswordHint(null);
                setPasswordError(null);
              }}
              value={currentPassword}
            />
          ) : null}
          <SettingsSecureField
            testID="e2e-new-password"
            label="New password"
            onChangeText={(value) => {
              setNewPassword(value);
              setPasswordHint(null);
              setPasswordError(null);
            }}
            value={newPassword}
          />
          <SettingsSecureField
            testID="e2e-confirm-password"
            label="Confirm new password"
            onChangeText={(value) => {
              setConfirmPassword(value);
              setPasswordHint(null);
              setPasswordError(null);
            }}
            value={confirmPassword}
          />
        </SettingsSection>
        {passwordError ? (
          <SettingsFormText
            tone="destructive"
            accessibilityLabel={passwordError}
            testID="e2e-password-error"
          >
            {passwordError}
          </SettingsFormText>
        ) : null}
      </SettingsEditSheet>
    </>
  );
}

async function authErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string;
      error?: { message?: string } | string;
    };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
    if (
      body.error &&
      typeof body.error === "object" &&
      typeof body.error.message === "string" &&
      body.error.message.trim()
    ) {
      return body.error.message;
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  } catch {
    // keep fallback
  }
  return fallback;
}
