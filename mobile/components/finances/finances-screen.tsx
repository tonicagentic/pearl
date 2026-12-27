import { useMemo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { EllipsisIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { FinancesHubBody } from "@/components/finances/finances-hub-body";
import { useFinancePush } from "@/components/finances/finance-navigation";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";

/** Finances hub with its options menu. */
export function FinancesScreen({
  leading = "drawer",
  onBack,
}: {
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
            onPress: () => openFinance("/finances/connections"),
          },
          {
            label: "Categories",
            systemImage: "tag",
            onPress: () =>
              router.push("/settings/money/chart-of-accounts" as never),
          },
          {
            label: "Settings",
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
        <FinancesHubBody />
      </View>
    </ScreenChrome>
  );
}
