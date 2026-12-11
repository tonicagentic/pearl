import { useState } from "react";
import * as Linking from "expo-linking";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import {
  fetchExpoProjectsCatalog,
  type CatalogExpoProject,
} from "@/src/catalog-client";

import {
  PluginCatalogSection,
  useCatalogLoad,
} from "./plugin-catalog-section";
import { FILTER_THRESHOLD } from "./plugin-helpers";

export function ExpoProjectsSection() {
  const { catalog, loading, error, reload } = useCatalogLoad(
    "expo-projects",
    fetchExpoProjectsCatalog,
    "Could not load projects.",
  );
  const [filter, setFilter] = useState("");

  const connected = catalog?.connected === true ? catalog : null;
  const projects = connected?.projects ?? [];
  const accounts = connected?.accounts ?? [];
  const username = connected?.username ?? "Expo";

  const needle = filter.trim().toLowerCase();
  const matches = (project: CatalogExpoProject) =>
    needle.length === 0 ||
    project.name.toLowerCase().includes(needle) ||
    project.slug.toLowerCase().includes(needle) ||
    project.fullName.toLowerCase().includes(needle) ||
    project.accountName.toLowerCase().includes(needle);

  const accountSections = accounts
    .map((account) => ({
      account,
      projects: projects.filter(
        (project) => project.accountId === account.id && matches(project),
      ),
    }))
    .filter((section) => needle.length === 0 || section.projects.length > 0);

  return (
    <PluginCatalogSection
      title="Projects"
      count={projects.length}
      description="Personal account and each organization, with every project Pearl can see."
      filter={{
        value: filter,
        onChange: setFilter,
        placeholder: "Filter projects",
        show: projects.length >= FILTER_THRESHOLD,
      }}
      loading={loading && !catalog}
      error={error}
      onRetry={() => void reload()}
      disconnectedMessage={
        catalog?.connected === false ? catalog.message : undefined
      }
    >
      {connected ? (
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
          {connected.truncated ? (
            <Text variant="caption">
              Showing the first {projects.length} projects. Open the Expo
              dashboard if you expected more.
            </Text>
          ) : null}
        </View>
      ) : null}
    </PluginCatalogSection>
  );
}

export function ExpoAccountProjects({
  title,
  projects,
  emptyLabel }: {
  readonly title: string;
  readonly projects: readonly CatalogExpoProject[];
  readonly emptyLabel: string;
}) {
  return (
 <View className="gap-2">
      <Text
        variant="caption"
        weight="medium"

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

