import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { AutomationsHubBody } from "@/components/automations/automations-hub-body";
import { ScreenChrome } from "@/components/navigation/screen-chrome";

/** Scheduled Jobs list + empty state — drawer hub or pushed from Jobs. */
export function AutomationsScreen({
  leading = "drawer",
  basePath = "/automations",
}: {
  readonly leading?: "drawer" | "back";
  readonly basePath?: "/automations" | "/scheduled-jobs";
} = {}) {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <ScreenChrome
      title="Scheduled Jobs"
      leading={leading}
      actions={[
        {
          label: "New Scheduled Job",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: () => router.push(`${basePath}/new` as never),
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <AutomationsHubBody scrollable basePath={basePath} />
      </View>
    </ScreenChrome>
  );
}
