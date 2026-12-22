import { useCallback, useMemo, useState } from "react";
import { Alert, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { homeTabBarHeight } from "@/components/home/home-tab-bar-layout";
import {
  hubContentPaddingTop,
  hubListContentBottom,
  hubScrollInsetAdjustment,
} from "@/components/ui/hub-list-padding";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/** Shared bottom inset + update prompt for goal/project detail hubs. */
export function useEntityDetailChrome<T extends string>(initialTab: T) {
  const [tab, setTab] = useState<T>(initialTab);
  const insets = useSafeAreaInsets();
  const headerHeight = useStableHeaderHeight();
  const contentTop = useMemo(
    () => hubContentPaddingTop(headerHeight),
    [headerHeight],
  );
  const scrollInsetAdjustment = useMemo(
    () => hubScrollInsetAdjustment(contentTop),
    [contentTop],
  );

  const contentBottom = useMemo(
    () =>
      hubListContentBottom({
        withFab: false,
        extra: homeTabBarHeight(insets.bottom),
      }),
    [insets.bottom],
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

  return {
    tab,
    setTab,
    contentTop,
    scrollInsetAdjustment,
    contentBottom,
    promptNewUpdate,
  };
}
