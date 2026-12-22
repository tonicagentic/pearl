import { useMemo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { EllipsisIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { FinancesHubBody } from "@/components/finances/finances-hub-body";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { type FinancesTab } from "@/components/finances/finances-subnav";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";

/** Finances hub: Overview | Taxes with contextual drill-downs and ... menu. */
export function FinancesScreen({
  initialTab = "overview",
  leading = "drawer",
  onBack,
}: {
  readonly initialTab?: FinancesTab;
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
} = {}) {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const openFinance = useFinancePush();
  const actions = useMemo<readonly ScreenChromeAction[]>(
    () => [
      {
        type: "menu",
        label: "Finances options",
        systemImage: "ellipsis",
        icon: EllipsisIcon,
        items: [
          {
            label: "Review & statements",
            systemImage: "checkmark.circle",
            onPress: () => openFinance("/finances/reconcile"),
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
    [openFinance],
  );

  return (
    <ScreenChrome
      title="Finances"
      leading={leading}
      onBack={onBack}
      actions={actions}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <FinancesHubBody scrollable initialTab={initialTab} />
      </View>
    </ScreenChrome>
  );
}
