import { useCallback, useEffect, useState } from "react";
import { Alert, Platform, Share, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { router } from "expo-router";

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

/**
 * Account settings: better-auth name + email, password change via a sheet,
 * and account deletion. Identity’s display name stays separate (fit / health
 * context).
 */
export function AccountScreen() {
  const { viewerEmail, viewerName, setViewerName, signOut } = useAuth();
  const [name, setName] = useState(viewerName ?? "");
  const [nameDraft, setNameDraft] = useState(viewerName ?? "");
  const [nameReady, setNameReady] = useState(Boolean(viewerName));
  const [nameSheetOpen, setNameSheetOpen] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameHint, setNameHint] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordHint, setPasswordHint] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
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
    if (nameReady || !viewerEmail) return;
    const fallback = viewerEmail.split("@")[0] || "";
    setName((current) => current || fallback);
    setNameDraft((current) => current || fallback);
    setNameReady(true);
  }, [nameReady, viewerEmail]);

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
        const name = `pearl-export-${stamp}.zip`;
        const buffer = await response.arrayBuffer();
        const file = new File(Paths.cache, name);
        file.create({ overwrite: true });
        file.write(new Uint8Array(buffer));
        if (Platform.OS === "ios") {
          await Share.share({ url: file.uri, title: name });
        } else if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            dialogTitle: name,
            mimeType: "application/zip",
            UTI: "public.zip-archive",
          });
        } else {
          await Share.share({ url: file.uri, title: name });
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
          throw new Error(await authErrorMessage(response, "Could not save name."));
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
        setPasswordSheetOpen(false);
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
            accessibilityLabel={`Email, ${viewerEmail ?? "not set"}`}
          />
        </SettingsSection>

        <SettingsSection title="Security">
          <SettingsRow
            label="Change password"
            onPress={openPasswordSheet}
            accessibilityLabel="Change password"
          />
        </SettingsSection>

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
        open={passwordSheetOpen}
        onClose={() => setPasswordSheetOpen(false)}
        title="Change password"
        footer={
          <SettingsButton
            testID="e2e-change-password-submit"
            disabled={passwordSaving}
            label={passwordSaving ? "Updating…" : "Update password"}
            onPress={onChangePassword}
          />
        }
      >
        <SettingsSection>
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
