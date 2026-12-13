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

/** Finances hub: Overview | Taxes with contextual drill-downs and ... menu. */
export function FinancesScreen({
  initialTab = "overview",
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
            label: "Reconcile",
            systemImage: "checkmark.circle",
            onPress: () => router.push("/more/finances/reconcile" as never),
          },
          {
            label: "Connected banks",
            systemImage: "building.columns",
            onPress: () =>
              router.push("/settings/money/bank-feeds" as never),
          },
          {
            label: "Categories",
            systemImage: "tag",
            onPress: () =>
              router.push("/settings/money/chart-of-accounts" as never),
          },
          {
            label: "Finances settings",
            systemImage: "gearshape",
            onPress: () => router.push("/settings/money" as never),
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
