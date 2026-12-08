import { useCallback, useMemo, useState } from "react";
import { Alert, Platform } from "react-native";

import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { LIQUID_GLASS_ADD_FAB_CLEARANCE } from "@/components/ui/liquid-glass-add-fab";

/** Shared FAB clearance + update prompt for goal/project detail hubs. */
export function useEntityDetailChrome<T extends string>(initialTab: T) {
  const [tab, setTab] = useState<T>(initialTab);

  const contentBottom = useMemo(
    () =>
      24 +
      HOME_TAB_BAR_ROW +
      HOME_TAB_BAR_FADE +
      LIQUID_GLASS_ADD_FAB_CLEARANCE,
    [],
  );

  const promptNewUpdate = useCallback(
    (opts: {
      readonly onPost: (body: string) => void | Promise<void>;
      readonly onFallbackToUpdatesTab?: () => void;
      readonly updatesTab?: T;
    }) => {
      const publish = (text: string | undefined) => {
        const body = text?.trim();
        if (!body) return;
        void Promise.resolve(opts.onPost(body)).catch(() => {});
      };
      if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
        Alert.prompt("New update", undefined, [
          { text: "Cancel", style: "cancel" },
          { text: "Post", onPress: publish },
        ]);
        return;
      }
      Alert.alert(
        "New update",
        "Type your update in the composer on the Updates tab.",
        [
          {
            text: "OK",
            onPress: () => {
              if (opts.updatesTab) setTab(opts.updatesTab);
              opts.onFallbackToUpdatesTab?.();
            },
          },
        ],
      );
    },
    [],
  );

  return { tab, setTab, contentBottom, promptNewUpdate };
}
