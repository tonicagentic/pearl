import { useCallback, useState } from "react";
import { View } from "react-native";
import { router, Stack } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { AnswersScreen } from "@/components/settings/answers-screen";
import { ResearchScreen } from "@/components/settings/research-screen";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { CalendarManagePanel } from "@/components/settings/plugins/plugin-calendar-panel";
import {
  CoderAdvanced,
  CoderBehavior,
  CoderTools,
} from "@/components/settings/plugins/plugin-coder-panel";
import { ConnectionPanel } from "@/components/settings/plugins/plugin-connection-panel";
import { CredentialConnectionPanel } from "@/components/settings/plugins/plugin-credential-panel";
import { GmailMailboxSummaryPanel } from "@/components/settings/plugins/plugin-gmail-panel";
import {
  CapabilitiesCard,
  StatusCard,
} from "@/components/settings/plugins/plugin-status";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { queryKeys } from "@/src/query-client";
import { isVaultProviderId } from "../../../lib/connections/credential-providers";
import { capabilitiesForPlugin } from "../../../lib/plugins/capabilities";
import {
  isConnectablePlugin,
  isCredentialPlugin,
  type PluginMarkId,
  type ResolvedPlugin,
} from "../../../lib/plugins/catalog";

/** Connection & plugin detail: centered hero, live status, and capabilities. */
export function PluginDetailScreen({
  plugin,
}: {
  readonly plugin: ResolvedPlugin;
}) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connectionGrants }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.credentialConnections,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.appleSyncStatus }),
        queryClient.invalidateQueries({ queryKey: queryKeys.connections }),
        queryClient.invalidateQueries({ queryKey: ["plugin-catalog"] }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  if (plugin.id === "search") {
    return <AnswersScreen />;
  }
  if (plugin.id === "researcher") {
    return <ResearchScreen />;
  }

  const pluginCapabilities = capabilitiesForPlugin(plugin.id);

  if (plugin.id === "coder") {
    return (
      <>
        <Stack.Screen options={{ title: plugin.label }} />
        <SheetScaffold
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
        >
          <View className="items-center gap-2 px-4 pb-1 pt-2">
            <PluginLogo id="coder" size={56} />
            <Text variant="title" weight="semibold" className="text-center">
              Coder
            </Text>
            <Text
              variant="secondary"
              tone="muted"
              className="text-center leading-5"
            >
              Builds in a cloud sandbox, opens GitHub PRs, and ships previews on
              Vercel and EAS.
            </Text>
          </View>

          <CoderBehavior />
          <CoderTools />
          <CoderAdvanced />
        </SheetScaffold>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: plugin.label }} />
      <SheetScaffold
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
      >
        <View className="items-center gap-2.5 px-2 pb-1 pt-2">
          <PluginLogo id={plugin.id as PluginMarkId} size={64} />
          <View className="items-center gap-1">
            <Text variant="title" weight="semibold" className="text-center">
              {plugin.label}
            </Text>
            <Text variant="secondary" tone="muted" className="text-center">
              {plugin.detail}
            </Text>
          </View>
          <Text
            variant="secondary"
            tone="muted"
            className="mt-0.5 text-center leading-5"
          >
            {plugin.description}
          </Text>
        </View>

        {isConnectablePlugin(plugin) && plugin.connectionId === "calendar" ? (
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
        ) : isCredentialPlugin(plugin) && plugin.id === "icloud-calendar" ? (
          <CalendarManagePanel />
        ) : isCredentialPlugin(plugin) && plugin.id === "apple-reminders" ? (
          <View className="gap-5">
            <StatusCard
              title="Apple Reminders Sync"
              body="Sync your iPhone and iCloud Reminders lists so Pearl can track due items and create or complete reminders with your approval."
            />
            <Button
              variant="primary"
              label="Manage Apple Reminders"
              onPress={() => router.push("/settings/reminders")}
            />
            {pluginCapabilities ? (
              <CapabilitiesCard
                capabilities={pluginCapabilities}
                heading="What Pearl can do"
              />
            ) : null}
          </View>
        ) : isCredentialPlugin(plugin) && plugin.id === "icloud-contacts" ? (
          <View className="gap-5">
            <StatusCard
              title="Apple Contacts Sync"
              body="Sync your iCloud and on-device Contacts directly from iOS so Pearl can look up people and contact details."
            />
            <Button
              variant="primary"
              label="Manage Apple Contacts"
              onPress={() => router.push("/settings/contacts")}
            />
            {pluginCapabilities ? (
              <CapabilitiesCard
                capabilities={pluginCapabilities}
                heading="What Pearl can do"
              />
            ) : null}
          </View>
        ) : isCredentialPlugin(plugin) && isVaultProviderId(plugin.id) ? (
          <CredentialConnectionPanel
            providerId={plugin.id}
            pluginLabel={plugin.label}
          />
        ) : plugin.kind === "builtin" ? (
          <>
            <StatusCard
              title="Enabled"
              body="This capability ships with Pearl and does not need a separate account connection."
            />
            {pluginCapabilities ? (
              <CapabilitiesCard
                capabilities={pluginCapabilities}
                heading="What Pearl can do"
              />
            ) : null}
          </>
        ) : (
          <StatusCard
            title="Coming soon"
            body="This connection is not available yet. Connect will appear here when it ships."
          />
        )}
      </SheetScaffold>
    </>
  );
}
