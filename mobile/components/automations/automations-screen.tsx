import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { AutomationsHubBody } from "@/components/automations/automations-hub-body";
import { ScreenChrome } from "@/components/navigation/screen-chrome";

/** Automations list + empty state — drawer hub chrome like Library / Projects. */
export function AutomationsScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <ScreenChrome
      title="Automations"
      leading="drawer"
      actions={[
        {
          label: "New Automation",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: () => router.push("/automations/new"),
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <AutomationsHubBody scrollable />
      </View>
    </ScreenChrome>
  );
}
