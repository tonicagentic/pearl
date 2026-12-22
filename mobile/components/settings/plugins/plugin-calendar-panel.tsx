import { View } from "react-native";
import { router } from "expo-router";
import { CalendarIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { GoogleAccountsPanel } from "./plugin-google-accounts-panel";

export function CalendarManagePanel() {
  return (
    <View className="gap-5">
      <GoogleAccountsPanel
        connectionId="calendar"
        pluginLabel="Google Calendar"
      />
      <Section title="Apple Calendar">
        <SettingsRow
          icon={
            <Icon as={CalendarIcon} className="size-5 text-muted-foreground" />
          }
          label="Manage Apple Calendar"
          detail="Sync calendars from this iPhone"
          onPress={() => router.push("/settings/calendar")}
        />
      </Section>
    </View>
  );
}
