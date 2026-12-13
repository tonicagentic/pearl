import { useMemo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { EllipsisIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { FinancesHubBody } from "@/components/finances/finances-hub-body";
import { type FinancesTab } from "@/components/finances/finances-subnav";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";

/** Finances: one view with in-place tabs (project / goal style). */
export function FinancesScreen({
  initialTab = "spend",
  leading = "drawer",
}: {
  readonly initialTab?: FinancesTab;
  readonly leading?: "drawer" | "back";
} = {}) {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const actions = useMemo<readonly ScreenChromeAction[]>(
    () => [
      {
        type: "menu",
        label: "Finances options",
        systemImage: "ellipsis",
        icon: EllipsisIcon,
        items: [
          {
            label: "Connected banks",
            systemImage: "building.columns",
            onPress: () =>
              router.push("/settings/money/bank-feeds" as never),
          },
          {
            label: "Categories",
            systemImage: "tag",
            onPress: () => router.push("/finances/accounts" as never),
          },
        ],
      },
    ],
    [],
  );

  return (
    <ScreenChrome title="Finances" leading={leading} actions={actions}>
      <View style={{ flex: 1, backgroundColor }}>
        <FinancesHubBody scrollable initialTab={initialTab} />
      </View>
    </ScreenChrome>
  );
}
