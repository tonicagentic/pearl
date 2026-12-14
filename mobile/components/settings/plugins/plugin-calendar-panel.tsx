import { View } from "react-native";
import { router } from "expo-router";
import { CalendarIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { capabilitiesForConnection } from "../../../../lib/plugins/capabilities";
import { CapabilitiesCard } from "./plugin-status";

export function CalendarManagePanel() {
  const googleCapabilities = capabilitiesForConnection("calendar");

  return (
    <View className="gap-5">
      <Section title="Calendar accounts">
        <SettingsRow
          icon={
            <Icon as={CalendarIcon} className="size-5 text-muted-foreground" />
          }
          label="Manage Calendar"
          detail="Connect Google Calendar or Apple Calendar"
          onPress={() => router.push("/settings/calendar")}
        />
      </Section>
      {googleCapabilities ? (
        <CapabilitiesCard
          capabilities={googleCapabilities}
          heading="What Pearl can do"
        />
      ) : null}
    </View>
  );
}
