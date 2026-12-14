import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { router, useFocusEffect } from "expo-router";
import { CameraIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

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
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text, TEXT_METRICS } from "@/components/ui/text";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/src/auth";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import { usePearlHairlineBorder } from "@/src/navigation-theme";
import {
  encodeProfilePhotoDataUrl,
  updateAccountPhoto,
} from "@/src/profile-photo";
import { sessionInvalid } from "@/src/session-store";
import { deleteTempFileSafe } from "@/src/local-data-wipe";
import {
  appLockPreferenceLabel,
  getAppLockPreference,
  isDeviceAuthEnrolled,
  requireStepUpAuth,
  restoreAppLockPreference,
  setAppLockPreference,
  subscribeAppLockPreference,
  type AppLockPreference,
} from "@/src/biometric-lock";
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
    viewerImage,
    setViewerName,
    setViewerImage,
    setViewerEmail,
    signOut,
  } = useAuth();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const mutedForegroundColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const hairlineBorder = usePearlHairlineBorder();

  const [name, setName] = useState(viewerName ?? "");
  const [nameDraft, setNameDraft] = useState(viewerName ?? "");
  const [nameReady, setNameReady] = useState(Boolean(viewerName));
  const [nameSaving, setNameSaving] = useState(false);
  const [nameHint, setNameHint] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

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
        const auth = await requireStepUpAuth("Confirm exporting your Pearl data");
        if (!auth.ok) {
          if (auth.error) setExportError(auth.error);
          return;
        }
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
        try {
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
        } finally {
          deleteTempFileSafe(file);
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

  const applyPickedPhoto = useCallback(
    async (asset: ImagePicker.ImagePickerAsset) => {
      setPhotoSaving(true);
      setPhotoError(null);
      try {
        const dataUrl = await encodeProfilePhotoDataUrl(asset);
        await updateAccountPhoto(dataUrl);
        setViewerImage(dataUrl);
      } catch (cause) {
        setPhotoError(
          cause instanceof Error ? cause.message : "Could not update photo.",
        );
      } finally {
        setPhotoSaving(false);
      }
    },
    [setViewerImage],
  );

  const pickPhotoFromLibrary = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      await applyPickedPhoto(asset);
    } catch (cause) {
      setPhotoError(
        cause instanceof Error ? cause.message : "Could not open photo library.",
      );
    }
  }, [applyPickedPhoto]);

  const takeProfilePhoto = useCallback(async () => {
    try {
      if (Platform.OS !== "web") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setPhotoError("Allow camera access to take a profile photo.");
          return;
        }
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      await applyPickedPhoto(asset);
    } catch (cause) {
      setPhotoError(
        cause instanceof Error ? cause.message : "Could not open camera.",
      );
    }
  }, [applyPickedPhoto]);

  const removeProfilePhoto = useCallback(async () => {
    setPhotoSaving(true);
    setPhotoError(null);
    try {
      await updateAccountPhoto(null);
      setViewerImage(null);
    } catch (cause) {
      setPhotoError(
        cause instanceof Error ? cause.message : "Could not remove photo.",
      );
    } finally {
      setPhotoSaving(false);
    }
  }, [setViewerImage]);

  const openPhotoMenu = useCallback(() => {
    if (photoSaving) return;
    setPhotoError(null);
    if (Platform.OS === "web") {
      void pickPhotoFromLibrary();
      return;
    }
    if (Platform.OS === "ios") {
      const options = viewerImage
        ? ["Choose Photo", "Take Photo", "Remove Photo", "Cancel"]
        : ["Choose Photo", "Take Photo", "Cancel"];
      const cancelButtonIndex = options.length - 1;
      const destructiveButtonIndex = viewerImage ? 2 : undefined;
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex,
          destructiveButtonIndex,
        },
        (index) => {
          if (index === 0) void pickPhotoFromLibrary();
          else if (index === 1) void takeProfilePhoto();
          else if (viewerImage && index === 2) void removeProfilePhoto();
        },
      );
      return;
    }
    Alert.alert("Profile photo", undefined, [
      { text: "Choose Photo", onPress: () => void pickPhotoFromLibrary() },
      { text: "Take Photo", onPress: () => void takeProfilePhoto() },
      ...(viewerImage
        ? [
            {
              text: "Remove Photo",
              style: "destructive" as const,
              onPress: () => void removeProfilePhoto(),
            },
          ]
        : []),
      { text: "Cancel", style: "cancel" },
    ]);
  }, [
    photoSaving,
    pickPhotoFromLibrary,
    removeProfilePhoto,
    takeProfilePhoto,
    viewerImage,
  ]);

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
    if (!trimmed) {
      setNameDraft(name);
      setNameError(null);
      return;
    }
    if (trimmed === name.trim() || nameSaving) return;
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
        setNameHint("Saved");
      } catch (cause) {
        setNameError(
          cause instanceof Error ? cause.message : "Could not save name.",
        );
      } finally {
        setNameSaving(false);
      }
    })();
  }, [name, nameDraft, nameSaving, setViewerName]);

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
        const auth = await requireStepUpAuth("Confirm changing your account email");
        if (!auth.ok) {
          if (auth.error) setEmailError(auth.error);
          return;
        }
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
        const data = (await response.json().catch(() => null)) as {
          status?: boolean;
          message?: string;
          user?: { email?: string };
        } | null;
        const updatedImmediately =
          data?.user?.email?.trim().toLowerCase() === trimmed;
        if (updatedImmediately) {
          setViewerEmail(trimmed);
          setEmailDraft(trimmed);
          setEmailHint("Email updated.");
        } else {
          setEmailHint(
            "Check your current email inbox to confirm the change.",
          );
        }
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
        const auth = await requireStepUpAuth(
          hasPassword
            ? "Confirm changing your password"
            : "Confirm setting your password",
        );
        if (!auth.ok) {
          if (auth.error) setPasswordError(auth.error);
          return;
        }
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
            body: JSON.stringify({
              authorizationCode: idToken.authorizationCode,
            }),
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
      const auth = await requireStepUpAuth("Confirm deleting your Pearl account");
      if (!auth.ok) {
        setDeleteBusy(false);
        if (auth.error) {
          Alert.alert("Authentication required", auth.error);
        }
        return;
      }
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

  const appLockPref = useSyncExternalStore(
    subscribeAppLockPreference,
    getAppLockPreference,
    getAppLockPreference,
  );
  useEffect(() => {
    void restoreAppLockPreference();
  }, []);

  const chooseAppLock = useCallback(() => {
    const options: readonly { pref: AppLockPreference; label: string }[] = [
      { pref: "off", label: "Off" },
      { pref: "immediate", label: "Immediately" },
      { pref: "1m", label: "After 1 minute" },
      { pref: "5m", label: "After 5 minutes" },
    ];
    const apply = async (next: AppLockPreference) => {
      if (next !== "off") {
        const enrolled = await isDeviceAuthEnrolled();
        if (!enrolled) {
          Alert.alert(
            "Passcode or Face ID required",
            "Set up Face ID, Touch ID, or a device passcode in iOS Settings before enabling App Lock.",
          );
          return;
        }
        const auth = await requireStepUpAuth("Enable Pearl App Lock");
        if (!auth.ok) return;
      } else if (appLockPref !== "off") {
        const auth = await requireStepUpAuth("Disable Pearl App Lock");
        if (!auth.ok) return;
      }
      await setAppLockPreference(next);
    };
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: "Require Face ID / Passcode",
          options: [...options.map((o) => o.label), "Cancel"],
          cancelButtonIndex: options.length,
        },
        (index) => {
          const picked = options[index];
          if (picked) void apply(picked.pref);
        },
      );
      return;
    }
    Alert.alert("App Lock", "Require Face ID or Passcode when returning to Pearl", [
      ...options.map((o) => ({
        text: o.label,
        onPress: () => void apply(o.pref),
      })),
      { text: "Cancel", style: "cancel" },
    ]);
  }, [appLockPref]);

  if (!nameReady) {
    return <LoadingCenter />;
  }

  const showGoogleRow =
    googleLink !== null ||
    (googleAvailable && (providersState?.configured.google ?? true));
  const showAppleRow =
    appleLink !== null ||
    (appleAvailable && (providersState?.configured.apple ?? true));

  const nameDirty =
    nameDraft.trim().length > 0 && nameDraft.trim() !== name.trim();

  return (
    <>
      <SettingsForm>
        <View className="items-center gap-2.5 pt-1 pb-1">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              viewerImage ? "Edit profile photo" : "Add profile photo"
            }
            disabled={photoSaving}
            onPress={openPhotoMenu}
            className="relative active:opacity-80"
          >
            <UserAvatar
              image={viewerImage}
              name={name}
              email={viewerEmail}
              size={88}
              shape="circle"
            />
            {photoSaving ? (
              <View
                className="absolute inset-0 items-center justify-center rounded-full bg-black/35"
              >
                <ActivityIndicator color="#ffffff" />
              </View>
            ) : (
              <View
                className="absolute right-0 bottom-0 size-7 items-center justify-center rounded-full bg-card"
                style={{ borderWidth: 1, borderColor: hairlineBorder }}
              >
                <Icon as={CameraIcon} className="size-3.5 text-foreground" />
              </View>
            )}
          </Pressable>
          <View className="flex-row items-center gap-3">
            <Pressable
              accessibilityRole="button"
              disabled={photoSaving}
              onPress={openPhotoMenu}
              className="rounded-full bg-muted px-3.5 py-1.5 active:opacity-75"
            >
              <Text variant="secondary" weight="medium" tone="default">
                {photoSaving
                  ? "Updating…"
                  : viewerImage
                    ? "Edit photo"
                    : "Add photo"}
              </Text>
            </Pressable>
            {Platform.OS === "web" && viewerImage && !photoSaving ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void removeProfilePhoto()}
                className="px-2 py-1.5 active:opacity-75"
              >
                <Text variant="secondary" tone="destructive">
                  Remove
                </Text>
              </Pressable>
            ) : null}
          </View>
          {photoError ? (
            <SettingsFormText tone="destructive">{photoError}</SettingsFormText>
          ) : null}
        </View>

        <SettingsSection title="Profile">
          <View>
            <View style={accountStyles.inlineRow}>
              <Text variant="label">Name</Text>
              <TextInput
                accessibilityLabel="Name"
                value={nameDraft}
                onChangeText={(value) => {
                  setNameDraft(value);
                  setNameHint(null);
                  setNameError(null);
                }}
                onSubmitEditing={onSaveName}
                onBlur={onSaveName}
                placeholder="Your name"
                placeholderTextColor={mutedForegroundColor}
                returnKeyType="done"
                autoCapitalize="words"
                autoCorrect={false}
                editable={!nameSaving}
                style={[
                  accountStyles.inlineInput,
                  { color: foregroundColor },
                ]}
              />
              {nameSaving ? (
                <ActivityIndicator size="small" />
              ) : nameDirty ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save name"
                  onPress={onSaveName}
                  className="rounded-full bg-foreground px-3 py-1 active:opacity-80"
                >
                  <Text
                    variant="caption"
                    weight="semibold"
                    className="text-background"
                  >
                    Save
                  </Text>
                </Pressable>
              ) : nameHint ? (
                <Text variant="caption" tone="muted">
                  {nameHint}
                </Text>
              ) : null}
            </View>
            <View
              className="ml-3.5 bg-border"
              style={{ height: StyleSheet.hairlineWidth }}
            />
          </View>
          <SettingsRow
            label="Email"
            detail={viewerEmail ?? "—"}
            onPress={openEmailSheet}
            accessibilityLabel={`Email, ${viewerEmail ?? "not set"}`}
          />
        </SettingsSection>

        {nameError ? (
          <SettingsFormText tone="destructive">{nameError}</SettingsFormText>
        ) : null}

        <SettingsSection title="Security">
          <SettingsRow
            label={hasPassword ? "Change password" : "Set password"}
            detail={hasPassword ? "Password set" : "Not set"}
            onPress={openPasswordSheet}
            accessibilityLabel={
              hasPassword ? "Change password" : "Set password"
            }
          />
          {Platform.OS !== "web" ? (
            <SettingsRow
              label="App Lock (Face ID / Passcode)"
              detail={appLockPreferenceLabel(appLockPref)}
              onPress={chooseAppLock}
              accessibilityLabel={`App Lock, ${appLockPreferenceLabel(appLockPref)}`}
            />
          ) : null}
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
        {emailHint ? (
          <SettingsFormText tone="secondary">{emailHint}</SettingsFormText>
        ) : null}

        <SettingsSection
          title="Data & privacy"
          footer="Downloads a ZIP archive containing your profile, memory, projects, goals, tasks, documents, decrypted wiki, scheduled jobs, and activity log."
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

const accountStyles = StyleSheet.create({
  inlineRow: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  inlineInput: {
    flex: 1,
    minWidth: 0,
    textAlign: "right",
    fontSize: TEXT_METRICS.body.fontSize,
    lineHeight: 20,
    paddingVertical: 4,
  },
});
