import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import { router, useFocusEffect } from "expo-router";

import { CoderToolsList } from "@/components/settings/code-section";
import { SettingsButton } from "@/components/settings/native";
import { PluginLogo } from "@/components/settings/plugin-logo";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  capabilitiesForConnection,
  capabilitiesForPlugin,
  type PluginCapabilities,
} from "../../../../lib/plugins/capabilities";
import {
  fetchExpoProjectsCatalog,
  fetchGithubReposCatalog,
  fetchVercelProjectsCatalog,
  fetchVercelResourcesCatalog,
  type CatalogExpoAccount,
  type CatalogExpoProject,
  type CatalogRepo,
  type CatalogVercelDomain,
  type CatalogVercelIntegration,
  type CatalogVercelProject,
  type CatalogVercelStore,
  type CatalogVercelTeam,
  type ExpoProjectsCatalog,
  type GithubReposCatalog,
  type VercelProjectsCatalog,
  type VercelResourcesCatalog,
} from "@/src/catalog-client";
import {
  authorizeConnection,
  getConnectionGrants,
  getConnections,
  revokeConnection,
  type ConnectionGrantSummary,
  type ConnectionId,
  type ConnectionStatus,
} from "@/src/connections-client";
import {
  listMailboxes,
  type MailboxClientSummary,
} from "@/src/mailboxes-client";
import {
  fetchSandboxSettings,
  type SandboxSettings,
} from "@/src/sandbox-settings-client";

import { DetailRow } from "./plugin-status";
import { CatalogFilter } from "./plugin-catalog-filter";
import { FILTER_THRESHOLD, validatedHttpsUrl } from "./plugin-helpers";

export function GithubAccessSections({
  github,
}: {
  readonly github: NonNullable<ConnectionGrantSummary["github"]>;
}) {
  return (
    <View className="gap-4">
      <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
        <Text variant="label">
          Organizations
        </Text>
        {github.orgs.length > 0 ? (
          <View className="gap-2">
            {github.orgs.map((org) => (
              <Text key={org} variant="body" numberOfLines={1}>
                {org}
              </Text>
            ))}
          </View>
        ) : (
          <Text variant="secondary">
            No organizations visible to this grant. Approve org access on
            GitHub if you need them.
          </Text>
        )}
      </View>

      <GithubReposCatalogSection />

      {github.repos.length > 0 ? (
        <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
          <Text variant="label">
            Workbench pins
          </Text>
          <View className="gap-2">
            {github.repos.map((repo) => (
              <Text key={repo.fullName} variant="secondary">
                <Text variant="secondary" tone="default">
                  {repo.fullName}
                </Text>
                {repo.canPush
                  ? " · can push"
                  : ` · blocked${repo.blockedReason ? `: ${repo.blockedReason}` : ""}`}
              </Text>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function GithubReposCatalogSection() {
  const [catalog, setCatalog] = useState<GithubReposCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchGithubReposCatalog();
      if (mounted.current) setCatalog(next);
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load repositories.",
        );
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const repos: readonly CatalogRepo[] =
    catalog?.connected === true ? catalog.repos : [];
  const needle = filter.trim().toLowerCase();
  const visible =
    needle.length === 0
      ? repos
      : repos.filter(
          (repo) =>
            repo.fullName.toLowerCase().includes(needle) ||
            (repo.description?.toLowerCase().includes(needle) ?? false),
        );
  const showFilter = repos.length >= FILTER_THRESHOLD;

  return (
    <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
      <Text variant="label">
        Repositories
        {catalog?.connected === true && repos.length > 0
          ? ` · ${repos.length}`
          : ""}
      </Text>
      <Text variant="secondary">
        Every repo this connection can see, most recently pushed first.
      </Text>

      {showFilter ? (
        <CatalogFilter
          value={filter}
          onChange={setFilter}
          placeholder="Filter repositories"
        />
      ) : null}

      {loading && !catalog ? (
        <ActivityIndicator accessibilityLabel="Loading repositories" />
      ) : null}

      {error ? (
        <View className="gap-2">
          <Text variant="secondary" tone="destructive" accessibilityRole="alert">
            {error}
          </Text>
          <SettingsButton hosted label="Retry" onPress={() => void load()} />
        </View>
      ) : null}

      {catalog?.connected === false ? (
        <Text variant="secondary">
          {catalog.message}
        </Text>
      ) : null}

      {catalog?.connected === true ? (
        visible.length > 0 ? (
          <View className="gap-3">
            {visible.map((repo) => (
              <Pressable
                key={repo.fullName}
                accessibilityRole="link"
                onPress={() => void Linking.openURL(repo.htmlUrl)}
                className="gap-1"
              >
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text variant="body" weight="medium" className="min-w-0 flex-1" numberOfLines={1}>
                    {repo.fullName}
                  </Text>
                  <Text variant="caption">
                    {repo.private ? "Private" : "Public"}
                  </Text>
                </View>
                {repo.description ? (
                  <Text variant="secondary" numberOfLines={2}>
                    {repo.description}
                  </Text>
                ) : null}
              </Pressable>
            ))}
            {catalog.truncated ? (
              <Text variant="caption">
                Showing the first {repos.length} repositories. Refine access on
                GitHub if you expected more.
              </Text>
            ) : null}
          </View>
        ) : (
          <Text variant="secondary">
            {needle
              ? "No repositories match that filter."
              : "No repositories visible yet. Reconnect GitHub if this looks wrong."}
          </Text>
        )
      ) : null}
    </View>
  );
}

