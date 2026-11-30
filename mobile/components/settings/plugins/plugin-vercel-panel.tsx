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

export function VercelProjectsSection({
  username,
}: {
  readonly username: string;
}) {
  const [catalog, setCatalog] = useState<VercelProjectsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchVercelProjectsCatalog();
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

  const projects: readonly CatalogVercelProject[] =
    catalog?.connected === true ? catalog.projects : [];
  const teams: readonly CatalogVercelTeam[] =
    catalog?.connected === true ? catalog.teams : [];
  const displayUsername =
    catalog?.connected === true ? catalog.username : username;
  const needle = filter.trim().toLowerCase();
  const matches = (project: CatalogVercelProject) =>
    needle.length === 0 ||
    project.name.toLowerCase().includes(needle) ||
    (project.framework?.toLowerCase().includes(needle) ?? false) ||
    (project.teamName?.toLowerCase().includes(needle) ?? false) ||
    (project.teamSlug?.toLowerCase().includes(needle) ?? false);
  const showFilter = projects.length >= FILTER_THRESHOLD;

  const personalProjects = projects.filter(
    (project) => project.teamId == null && matches(project),
  );
  const teamSections = teams
    .map((team) => ({
      team,
      projects: projects.filter(
        (project) => project.teamId === team.id && matches(project),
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
        Every project on your personal account and each team, newest updates
        first.
      </Text>

      {showFilter ? (
        <CatalogFilter
          value={filter}
          onChange={setFilter}
          placeholder="Filter projects"
        />
      ) : null}

      {loading && !catalog ? (
        <ActivityIndicator accessibilityLabel="Loading projects" />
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
        <View className="gap-4">
          <VercelAccountProjects
            title={`Personal · ${displayUsername}`}
            projects={personalProjects}
            emptyLabel={
              needle
                ? "No personal projects match that filter."
                : "No projects on the personal account."
            }
          />
          {teamSections.map(({ team, projects: teamProjects }) => (
            <VercelAccountProjects
              key={team.id}
              title={`${team.name} · ${team.slug}`}
              projects={teamProjects}
              emptyLabel="No projects on this team."
            />
          ))}
          {catalog.skippedTeams.length > 0 ? (
            <Text variant="caption">
              Skipped {catalog.skippedTeams.map((team) => team.slug).join(", ")}{" "}
              (no access).
            </Text>
          ) : null}
          {catalog.truncated ? (
            <Text variant="caption">
              Showing the first {projects.length} projects. Open the Vercel
              dashboard if you expected more.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function VercelAccountProjects({
  title,
  projects,
  emptyLabel,
}: {
  readonly title: string;
  readonly projects: readonly CatalogVercelProject[];
  readonly emptyLabel: string;
}) {
  return (
    <View className="gap-2">
      <Text variant="caption" weight="medium" className="uppercase tracking-[0.04em]">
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
                {[project.framework, project.updatedAt
                  ? `Updated ${new Date(project.updatedAt).toLocaleDateString()}`
                  : null]
                  .filter(Boolean)
                  .join(" · ") || "Open in Vercel"}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text variant="secondary">
          {emptyLabel}
        </Text>
      )}
    </View>
  );
}

const STORE_KIND_LABEL: Record<CatalogVercelStore["kind"], string> = {
  blob: "Blob",
  postgres: "Postgres",
  "edge-config": "Edge Config",
  kv: "KV",
  other: "Store",
};

export function VercelResourcesSections({
  username,
}: {
  readonly username: string;
}) {
  const [catalog, setCatalog] = useState<VercelResourcesCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState("");
  const [integrationFilter, setIntegrationFilter] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchVercelResourcesCatalog();
      if (mounted.current) setCatalog(next);
    } catch (cause) {
      if (mounted.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not load resources.",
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

  const domains: readonly CatalogVercelDomain[] =
    catalog?.connected === true ? catalog.domains : [];
  const integrations: readonly CatalogVercelIntegration[] =
    catalog?.connected === true ? catalog.integrations : [];
  const stores: readonly CatalogVercelStore[] =
    catalog?.connected === true ? catalog.stores : [];
  const teams: readonly CatalogVercelTeam[] =
    catalog?.connected === true ? catalog.teams : [];
  const displayUsername =
    catalog?.connected === true ? catalog.username : username;

  const filterDomains = (needle: string) => {
    const q = needle.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (domain) =>
        domain.name.toLowerCase().includes(q) ||
        (domain.teamName?.toLowerCase().includes(q) ?? false) ||
        (domain.teamSlug?.toLowerCase().includes(q) ?? false),
    );
  };
  const filterIntegrations = (needle: string) => {
    const q = needle.trim().toLowerCase();
    if (!q) return integrations;
    return integrations.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        (item.teamName?.toLowerCase().includes(q) ?? false),
    );
  };
  const filterStores = (needle: string) => {
    const q = needle.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter(
      (store) =>
        store.name.toLowerCase().includes(q) ||
        STORE_KIND_LABEL[store.kind].toLowerCase().includes(q) ||
        (store.teamName?.toLowerCase().includes(q) ?? false),
    );
  };

  const visibleDomains = filterDomains(domainFilter);
  const visibleIntegrations = filterIntegrations(integrationFilter);
  const visibleStores = filterStores(storeFilter);

  const groupByAccount = <T extends { readonly teamId: string | null }>(
    items: readonly T[],
  ) => {
    const personal = items.filter((item) => item.teamId == null);
    const teamGroups = teams.map((team) => ({
      team,
      items: items.filter((item) => item.teamId === team.id),
    }));
    return { personal, teamGroups };
  };

  return (
    <View className="gap-4">
      {loading && !catalog ? (
        <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
          <ActivityIndicator accessibilityLabel="Loading Vercel resources" />
        </View>
      ) : null}

      {error ? (
        <View className="gap-2 rounded-[18px] bg-card px-4 py-4">
          <Text variant="secondary" tone="destructive" accessibilityRole="alert">
            {error}
          </Text>
          <SettingsButton hosted label="Retry" onPress={() => void load()} />
        </View>
      ) : null}

      {catalog?.connected === false ? (
        <View className="gap-2 rounded-[18px] bg-card px-4 py-4">
          <Text variant="secondary">
            {catalog.message}
          </Text>
        </View>
      ) : null}

      {catalog?.connected === true ? (
        <>
          <VercelResourceCard
            title="Domains"
            count={domains.length}
            description="Registered domains on your personal account and each team."
            filter={domainFilter}
            onFilterChange={setDomainFilter}
            showFilter={domains.length >= FILTER_THRESHOLD}
            filterPlaceholder="Filter domains"
            truncated={catalog.truncated.domains}
            truncatedLabel={`Showing the first ${domains.length} domains.`}
            skippedTeams={catalog.skippedTeams}
          >
            {(() => {
              const { personal, teamGroups } = groupByAccount(visibleDomains);
              const needle = domainFilter.trim();
              return (
                <View className="gap-4">
                  <VercelAccountResourceList
                    title={`Personal · ${displayUsername}`}
                    emptyLabel={
                      needle
                        ? "No personal domains match that filter."
                        : "No domains on the personal account."
                    }
                    items={personal.map((domain) => ({
                      key: `${domain.teamId ?? "personal"}:${domain.name}`,
                      title: domain.name,
                      subtitle: [
                        domain.verified ? "Verified" : "Unverified",
                        domain.serviceType,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      url: domain.dashboardUrl,
                    }))}
                  />
                  {teamGroups
                    .filter(
                      (group) => needle.length === 0 || group.items.length > 0,
                    )
                    .map(({ team, items }) => (
                      <VercelAccountResourceList
                        key={team.id}
                        title={`${team.name} · ${team.slug}`}
                        emptyLabel="No domains on this team."
                        items={items.map((domain) => ({
                          key: `${domain.teamId}:${domain.name}`,
                          title: domain.name,
                          subtitle: [
                            domain.verified ? "Verified" : "Unverified",
                            domain.serviceType,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                          url: domain.dashboardUrl,
                        }))}
                      />
                    ))}
                </View>
              );
            })()}
          </VercelResourceCard>

          <VercelResourceCard
            title="Integrations"
            count={integrations.length}
            description="Installed integrations across personal and team accounts."
            filter={integrationFilter}
            onFilterChange={setIntegrationFilter}
            showFilter={integrations.length >= FILTER_THRESHOLD}
            filterPlaceholder="Filter integrations"
            truncated={catalog.truncated.integrations}
            truncatedLabel={`Showing the first ${integrations.length} integrations.`}
            skippedTeams={catalog.skippedTeams}
          >
            {(() => {
              const { personal, teamGroups } =
                groupByAccount(visibleIntegrations);
              const needle = integrationFilter.trim();
              return (
                <View className="gap-4">
                  <VercelAccountResourceList
                    title={`Personal · ${displayUsername}`}
                    emptyLabel={
                      needle
                        ? "No personal integrations match that filter."
                        : "No integrations on the personal account."
                    }
                    items={personal.map((item) => ({
                      key: item.id,
                      title: item.name,
                      subtitle: [
                        item.slug,
                        item.status,
                        item.projectCount != null
                          ? `${item.projectCount} projects`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      url: item.dashboardUrl,
                    }))}
                  />
                  {teamGroups
                    .filter(
                      (group) => needle.length === 0 || group.items.length > 0,
                    )
                    .map(({ team, items }) => (
                      <VercelAccountResourceList
                        key={team.id}
                        title={`${team.name} · ${team.slug}`}
                        emptyLabel="No integrations on this team."
                        items={items.map((item) => ({
                          key: item.id,
                          title: item.name,
                          subtitle: [
                            item.slug,
                            item.status,
                            item.projectCount != null
                              ? `${item.projectCount} projects`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                          url: item.dashboardUrl,
                        }))}
                      />
                    ))}
                </View>
              );
            })()}
          </VercelResourceCard>

          <VercelResourceCard
            title="Storage"
            count={stores.length}
            description="Blob, Postgres, Edge Config, and other stores."
            filter={storeFilter}
            onFilterChange={setStoreFilter}
            showFilter={stores.length >= FILTER_THRESHOLD}
            filterPlaceholder="Filter stores"
            truncated={catalog.truncated.stores}
            truncatedLabel={`Showing the first ${stores.length} stores.`}
            skippedTeams={catalog.skippedTeams}
          >
            {(() => {
              const { personal, teamGroups } = groupByAccount(visibleStores);
              const needle = storeFilter.trim();
              return (
                <View className="gap-4">
                  <VercelAccountResourceList
                    title={`Personal · ${displayUsername}`}
                    emptyLabel={
                      needle
                        ? "No personal stores match that filter."
                        : "No storage on the personal account."
                    }
                    items={personal.map((store) => ({
                      key: store.id,
                      title: store.name,
                      subtitle: [
                        STORE_KIND_LABEL[store.kind],
                        store.region,
                        store.status,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      url: store.dashboardUrl,
                    }))}
                  />
                  {teamGroups
                    .filter(
                      (group) => needle.length === 0 || group.items.length > 0,
                    )
                    .map(({ team, items }) => (
                      <VercelAccountResourceList
                        key={team.id}
                        title={`${team.name} · ${team.slug}`}
                        emptyLabel="No storage on this team."
                        items={items.map((store) => ({
                          key: store.id,
                          title: store.name,
                          subtitle: [
                            STORE_KIND_LABEL[store.kind],
                            store.region,
                            store.status,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                          url: store.dashboardUrl,
                        }))}
                      />
                    ))}
                </View>
              );
            })()}
          </VercelResourceCard>
        </>
      ) : null}
    </View>
  );
}

export function VercelResourceCard({
  title,
  count,
  description,
  filter,
  onFilterChange,
  showFilter,
  filterPlaceholder,
  truncated,
  truncatedLabel,
  skippedTeams,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly description: string;
  readonly filter: string;
  readonly onFilterChange: (next: string) => void;
  readonly showFilter: boolean;
  readonly filterPlaceholder: string;
  readonly truncated: boolean;
  readonly truncatedLabel: string;
  readonly skippedTeams: readonly {
    readonly id: string;
    readonly slug: string;
  }[];
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
      <Text variant="label">
        {title}
        {count > 0 ? ` · ${count}` : ""}
      </Text>
      <Text variant="secondary">
        {description}
      </Text>
      {showFilter ? (
        <CatalogFilter
          value={filter}
          onChange={onFilterChange}
          placeholder={filterPlaceholder}
        />
      ) : null}
      {children}
      {skippedTeams.length > 0 ? (
        <Text variant="caption">
          Skipped {skippedTeams.map((team) => team.slug).join(", ")} (no
          access).
        </Text>
      ) : null}
      {truncated ? (
        <Text variant="caption">
          {truncatedLabel}
        </Text>
      ) : null}
    </View>
  );
}

export function VercelAccountResourceList({
  title,
  items,
  emptyLabel,
}: {
  readonly title: string;
  readonly items: readonly {
    readonly key: string;
    readonly title: string;
    readonly subtitle: string;
    readonly url: string;
  }[];
  readonly emptyLabel: string;
}) {
  return (
    <View className="gap-2">
      <Text variant="caption" weight="medium" className="uppercase tracking-[0.04em]">
        {title}
      </Text>
      {items.length > 0 ? (
        <View className="gap-3">
          {items.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="link"
              onPress={() => void Linking.openURL(item.url)}
              className="gap-0.5"
            >
              <Text variant="body" weight="medium" numberOfLines={1}>
                {item.title}
              </Text>
              {item.subtitle ? (
                <Text variant="caption">
                  {item.subtitle}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : (
        <Text variant="secondary">
          {emptyLabel}
        </Text>
      )}
    </View>
  );
}

