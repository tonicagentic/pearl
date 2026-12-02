import { View } from "react-native";
import { router } from "expo-router";

import { SettingsButton } from "@/components/settings/native";
import { Text } from "@/components/ui/text";
import { capabilitiesForConnection } from "../../../../lib/plugins/capabilities";
import { CapabilitiesCard } from "./plugin-status";

export function CalendarManagePanel() {
  const googleCapabilities = capabilitiesForConnection("calendar");

  return (
    <View className="gap-4">
      <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
        <Text variant="label">Calendar accounts</Text>
        <Text variant="secondary">
          Manage Google Calendar from Plugins or Settings.
        </Text>
        <SettingsButton
          hosted
          label="Manage Calendar"
          onPress={() => router.push("/settings/calendar")}
        />
      </View>
      {googleCapabilities ? (
        <CapabilitiesCard
          capabilities={googleCapabilities}
          heading="Google Calendar"
        />
      ) : null}
    </View>
  );
}
