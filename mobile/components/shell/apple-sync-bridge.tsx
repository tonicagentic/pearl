import { useEffect } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { syncEnabledAppleSources } from "@/src/apple-sync";
import { useAuth } from "@/src/auth";

/**
 * Quietly syncs enabled on-device Apple Calendar, Reminders, and Contacts
 * snapshots and runs any queued EventKit writes whenever the iOS app becomes
 * active for a signed-in user.
 */
export function AppleSyncBridge() {
  const { signedIn, isAnonymous, restoring } = useAuth();

  useEffect(() => {
    if (Platform.OS !== "ios" || restoring || !signedIn || isAnonymous) {
      return;
    }

    void syncEnabledAppleSources();

    const subscription = AppState.addEventListener(
      "change",
      (next: AppStateStatus) => {
        if (next === "active") {
          void syncEnabledAppleSources();
        }
      },
    );

    return () => {
      subscription.remove();
    };
  }, [restoring, signedIn, isAnonymous]);

  return null;
}
