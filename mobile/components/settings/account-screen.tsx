import { useCallback, useEffect, useState } from "react";
import { Alert, Platform } from "react-native";
import { router } from "expo-router";

// RN form (not SwiftUI Host): Maestro can type into secure fields and press
// Delete reliably. Other settings screens keep the native iOS Form look.
import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
  SettingsSecureField,
} from "@/components/settings/native/settings-form-rn";
import { LoadingCenter } from "@/components/ui/loading-center";
import { useAuth } from "@/src/auth";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import { sessionInvalid } from "@/src/session-store";

/**
 * Account settings: better-auth name + email, an in-app password change,
 * and account deletion. Identity’s display name stays separate (fit / health
 * context).
 */
export function AccountScreen() {
  const { viewerEmail, viewerName, setViewerName, signOut } = useAuth();
  const [name, setName] = useState(viewerName ?? "");
  const [nameReady, setNameReady] = useState(Boolean(viewerName));
  const [nameSaving, setNameSaving] = useState(false);
  const [nameHint, setNameHint] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordHint, setPasswordHint] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (viewerName != null) {
      setName(viewerName);
      setNameReady(true);
    }
  }, [viewerName]);

  useEffect(() => {
    if (nameReady || !viewerEmail) return;
    setName((current) => current || viewerEmail.split("@")[0] || "");
    setNameReady(true);
  }, [nameReady, viewerEmail]);

  const onSaveName = useCallback(() => {
    const trimmed = name.trim();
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
          throw new Error(await authErrorMessage(response, "Could not save name."));
        }
        setViewerName(trimmed);
        setName(trimmed);
        setNameHint("Saved.");
      } catch (cause) {
        setNameError(
          cause instanceof Error ? cause.message : "Could not save name.",
        );
      } finally {
        setNameSaving(false);
      }
    })();
  }, [name, nameSaving, setViewerName]);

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
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    setPasswordSaving(true);
    void (async () => {
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/auth/change-password`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({
            currentPassword,
            newPassword,
          }),
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await authErrorMessage(response, "Could not change password."),
          );
        }
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordHint("Password updated");
      } catch (cause) {
        setPasswordError(
          cause instanceof Error ? cause.message : "Could not change password.",
        );
      } finally {
        setPasswordSaving(false);
      }
    })();
  }, [confirmPassword, currentPassword, newPassword, passwordSaving]);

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
      "This removes your chats, projects, and connection grants on this host. It cannot be undone. An App Store subscription keeps renewing until you cancel it in Apple ID account settings.";
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(`${title}\n\n${body}`)) {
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

  return (
    <SettingsForm>
      <SettingsSection title="Profile">
        <SettingsField
          label="Name"
          onChangeText={(value) => {
            setName(value);
            setNameHint(null);
            setNameError(null);
          }}
          value={name}
        />
        <SettingsLabeledValue label="Email" value={viewerEmail ?? "—"} />
      </SettingsSection>

      {nameError ? (
        <SettingsFormText tone="destructive">{nameError}</SettingsFormText>
      ) : null}
      {nameHint ? <SettingsFormText tone="secondary">{nameHint}</SettingsFormText> : null}

      <SettingsSection>
        <SettingsButton
          disabled={nameSaving || !name.trim()}
          label={nameSaving ? "Saving…" : "Save name"}
          onPress={onSaveName}
        />
      </SettingsSection>

      <SettingsSection title="Password">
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
      {passwordHint ? (
        <SettingsFormText
          tone="secondary"
          accessibilityLabel={passwordHint}
          testID="e2e-password-hint"
        >
          {passwordHint}
        </SettingsFormText>
      ) : null}

      <SettingsSection>
        <SettingsButton
          disabled={passwordSaving}
          label={passwordSaving ? "Updating…" : "Change password"}
          onPress={onChangePassword}
        />
      </SettingsSection>

      <SettingsSection>
        {deleteConfirmOpen ? (
          <>
            <SettingsFormText
              tone="destructive"
              accessibilityLabel="Delete your Pearl account?"
              testID="e2e-delete-account-confirm-title"
            >
              Delete your Pearl account?
            </SettingsFormText>
            <SettingsFormText tone="secondary">
              This removes your chats, projects, and connection grants on this
              host. It cannot be undone. An App Store subscription keeps
              renewing until you cancel it in Apple ID account settings.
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
          </>
        ) : (
          <SettingsButton
            testID="e2e-delete-account"
            destructive
            label="Delete account"
            onPress={confirmDeleteAccount}
          />
        )}
      </SettingsSection>
    </SettingsForm>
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
