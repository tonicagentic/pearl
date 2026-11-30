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

import { FILTER_THRESHOLD } from "./plugin-helpers";
import { CatalogFilter } from "./plugin-catalog-filter";

export function ExpoProjectsSection() {
  const [catalog, setCatalog] = useState<ExpoProjectsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchExpoProjectsCatalog();
      if (mounted.current) setCatalog(next);
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not load projects.",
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

  const projects: readonly CatalogExpoProject[] =
    catalog?.connected === true ? catalog.projects : [];
  const accounts: readonly CatalogExpoAccount[] =
    catalog?.connected === true ? catalog.accounts : [];
  const username =
    catalog?.connected === true ? catalog.username : "Expo";
  const needle = filter.trim().toLowerCase();
  const matches = (project: CatalogExpoProject) =>
    needle.length === 0 ||
    project.name.toLowerCase().includes(needle) ||
    project.slug.toLowerCase().includes(needle) ||
    project.fullName.toLowerCase().includes(needle) ||
    project.accountName.toLowerCase().includes(needle);
  const showFilter = projects.length >= FILTER_THRESHOLD;

  const accountSections = accounts
    .map((account) => ({
      account,
      projects: projects.filter(
        (project) => project.accountId === account.id && matches(project),
      ),
    }))
    .filter((section) => needle.length === 0 || section.projects.length > 0);

  return (
    <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
      <Text variant="label">
        Projects
        {catalog?.connected === true && projects.length > 0
          ? ` · ${projects.length}`
          : ""}
      </Text>
      <Text variant="secondary">
        Personal account and each organization, with every project Pearl can
        see.
      </Text>

      {showFilter ? (
        <CatalogFilter
          value={filter}
          onChange={setFilter}
          placeholder="Filter projects"
        />
      ) : null}

      {loading && !catalog ? (
        <ActivityIndicator accessibilityLabel="Loading Expo projects" />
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
        <Text variant="secondary">{catalog.message}</Text>
      ) : null}

      {catalog?.connected === true ? (
        <View className="gap-4">
          {accountSections.map(({ account, projects: accountProjects }) => (
            <ExpoAccountProjects
              key={account.id}
              title={
                account.isPersonal
                  ? `Personal · ${username}`
                  : `${account.name}`
              }
              projects={accountProjects}
              emptyLabel={
                needle
                  ? "No projects match that filter."
                  : "No projects on this account."
              }
            />
          ))}
          {catalog.truncated ? (
            <Text variant="caption">
              Showing the first {projects.length} projects. Open the Expo
              dashboard if you expected more.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function ExpoAccountProjects({
  title,
  projects,
  emptyLabel,
}: {
  readonly title: string;
  readonly projects: readonly CatalogExpoProject[];
  readonly emptyLabel: string;
}) {
  return (
    <View className="gap-2">
      <Text
        variant="caption"
        weight="medium"
        className="uppercase tracking-[0.04em]"
      >
        {title}
      </Text>
      {projects.length > 0 ? (
        <View className="gap-3">
          {projects.map((project) => (
            <Pressable
              key={project.id}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(project.dashboardUrl)}
              className="gap-0.5"
            >
              <Text variant="body" weight="medium" numberOfLines={1}>
                {project.name}
              </Text>
              <Text variant="caption">
                {project.fullName}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text variant="secondary">{emptyLabel}</Text>
      )}
    </View>
  );
}

