import { useCallback, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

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
import { GoogleAccountsPanel } from "@/components/settings/plugins/plugin-google-accounts-panel";
import {
  CapabilitiesCard,
  StatusCard,
} from "@/components/settings/plugins/plugin-status";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { fetchBillingStatus } from "@/src/billing-client";
import { GOOGLE_WORKSPACE_CONNECTION_IDS } from "@/src/google-accounts-client";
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
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    enabled: plugin.id === "coder",
  });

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
        queryClient.invalidateQueries({ queryKey: queryKeys.billingStatus }),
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
    const billingStatus = billingQuery.data;
    const freeTier =
      billingStatus?.tier === "free" ||
      billingStatus?.free === true ||
      billingStatus?.modelAccess === "token-pass";

    return (
      <>
        <Stack.Screen options={{ title: "Cloud Coding" }} />
        <SheetScaffold
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
        >
          <View className="items-center gap-2 px-4 pb-1 pt-2">
            <PluginLogo id="coder" size={56} />
            <Text variant="title" weight="semibold" className="text-center">
              Cloud Coding
            </Text>
            <Text
              variant="secondary"
              tone="muted"
              className="text-center leading-5"
            >
              Pearl can build websites and apps on a cloud computer, open
              GitHub pull requests, and deploy your work to production.
            </Text>
          </View>

          {billingQuery.isPending ? (
            <View className="items-center py-8">
              <ActivityIndicator />
            </View>
          ) : freeTier ? (
            <CloudCodingUpgrade />
          ) : (
            <>
              <CoderBehavior />
              <CoderTools />
              <CoderAdvanced />
            </>
          )}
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
          ) : GOOGLE_WORKSPACE_CONNECTION_IDS.has(plugin.connectionId) ? (
            <GoogleAccountsPanel
              connectionId={plugin.connectionId}
              pluginLabel={plugin.label}
            />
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

function CloudCodingUpgrade() {
  return (
    <SettingsCard>
      <View className="gap-4 px-5 py-5">
        <View className="items-start gap-2">
          <View className="rounded-full bg-primary/15 px-3 py-1">
            <Text variant="caption" weight="semibold" tone="primary">
              PRO FEATURE
            </Text>
          </View>
          <Text variant="title" weight="semibold">
            Upgrade to use Cloud Coding
          </Text>
          <Text variant="body" tone="muted" className="leading-[22px]">
            Cloud Coding is included with Pearl Monthly. Upgrade to give Pearl
            a cloud computer for building apps, creating pull requests, and
            deploying to production.
          </Text>
        </View>
        <Button
          label="Upgrade to Pearl Monthly"
          onPress={() => router.push("/settings/billing")}
        />
      </View>
    </SettingsCard>
  );
}
