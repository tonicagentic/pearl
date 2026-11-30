import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { FinancesHubBody } from "@/components/finances/finances-hub-body";
import { type FinancesTab } from "@/components/finances/finances-subnav";
import { ScreenChrome } from "@/components/navigation/screen-chrome";

/** Drawer → Finances: one view with in-place tabs (project / goal style). */
export function FinancesScreen({
  initialTab = "spend",
}: {
  readonly initialTab?: FinancesTab;
} = {}) {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <ScreenChrome title="Finances" leading="drawer">
      <View style={{ flex: 1, backgroundColor }}>
        <FinancesHubBody scrollable initialTab={initialTab} />
      </View>
    </ScreenChrome>
  );
}