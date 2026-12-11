import { Redirect, useLocalSearchParams } from "expo-router";

import { PluginDetailScreen } from "@/components/settings/plugin-detail-screen";
import {
  CODER_SETTINGS_ENABLED,
  GMAIL_ENABLED,
} from "@/src/feature-flags";
import {
  getPluginById,
  isMarketplacePluginId,
} from "@/src/plugins-catalog";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Plugin detail route; requires auth and a known marketplace plugin id. */
export default function PluginDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pluginId = parseSingleParam(id);

  if (!pluginId || !isMarketplacePluginId(pluginId)) {
    return <Redirect href="/settings/plugins" />;
  }

  if (
    (pluginId === "gmail" && !GMAIL_ENABLED) ||
    (pluginId === "coder" && !CODER_SETTINGS_ENABLED)
  ) {
    return <Redirect href="/settings" />;
  }

  const plugin = getPluginById(pluginId);
  if (!plugin) {
    return <Redirect href="/settings/plugins" />;
  }

  if (plugin.kind === "coming_soon") {
    return <Redirect href="/settings/plugins" />;
  }

  return (
    <RequireSignedIn>
      <PluginDetailScreen plugin={plugin} />
    </RequireSignedIn>
  );
}
