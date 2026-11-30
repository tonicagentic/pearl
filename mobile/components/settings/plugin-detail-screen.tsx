import { View } from "react-native";
import { Stack } from "expo-router";

import { AnswersScreen } from "@/components/settings/answers-screen";
import { ResearchScreen } from "@/components/settings/research-screen";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { CalendarManagePanel } from "@/components/settings/plugins/plugin-calendar-panel";
import { CoderSandbox, CoderTools } from "@/components/settings/plugins/plugin-coder-panel";
import { ConnectionPanel } from "@/components/settings/plugins/plugin-connection-panel";
import { GmailMailboxSummaryPanel } from "@/components/settings/plugins/plugin-gmail-panel";
import {
  CapabilitiesCard,
  StatusCard,
} from "@/components/settings/plugins/plugin-status";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Text } from "@/components/ui/text";
import {
  capabilitiesForPlugin,
} from "../../../lib/plugins/capabilities";
import {
  isConnectablePlugin,
  isCredentialPlugin,
  type ResolvedPlugin,
} from "../../../lib/plugins/catalog";

/** Plugin detail: capability copy plus connection actions when applicable. */
export function PluginDetailScreen({
  plugin,
}: {
  readonly plugin: ResolvedPlugin;
}) {
  if (plugin.id === "search") {
    return <AnswersScreen />;
  }
  if (plugin.id === "researcher") {
    return <ResearchScreen />;
  }

  const builtinCapabilities =
    plugin.kind === "builtin" ? capabilitiesForPlugin(plugin.id) : null;

  return (
    <>
      <Stack.Screen options={{ title: plugin.label }} />
      <SheetScaffold>
        <View className="flex-row items-start gap-4 px-1">
          <PluginLogo id={plugin.id} size={56} />
          <View className="min-w-0 flex-1 gap-1">
            <Text variant="title">
              {plugin.label}
            </Text>
            <Text variant="body" tone="muted">
              {plugin.detail}
            </Text>
          </View>
        </View>

        <Text variant="body" className="px-1">
          {plugin.description}
        </Text>

        {(isConnectablePlugin(plugin) && plugin.connectionId === "calendar") ||
        (isCredentialPlugin(plugin) && plugin.id === "icloud-calendar") ? (
          <CalendarManagePanel />
        ) : isConnectablePlugin(plugin) ? (
          plugin.connectionId === "gmail" ? (
            <GmailMailboxSummaryPanel />
          ) : (
            <ConnectionPanel
              connectionId={plugin.connectionId}
              pluginLabel={plugin.label}
            />
          )
        ) : plugin.kind === "builtin" ? (
          <>
            <StatusCard
              title="Enabled"
              body="This capability ships with Pearl and does not need a separate account connection."
            />
            {builtinCapabilities ? (
              <CapabilitiesCard
                capabilities={builtinCapabilities}
                heading="What Pearl can do"
              />
            ) : null}
            {plugin.id === "coder" ? (
              <>
                <CoderSandbox />
                <CoderTools />
              </>
            ) : null}
          </>
        ) : (
          <StatusCard
            title="Coming soon"
            body="This plugin is listed for the catalog preview. Connect will appear here when the connector ships."
          />
        )}
      </SheetScaffold>
    </>
  );
}
