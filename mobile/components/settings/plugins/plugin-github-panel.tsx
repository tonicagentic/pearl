import { useState } from "react";
import * as Linking from "expo-linking";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { fetchGithubReposCatalog } from "@/src/catalog-client";
import type { ConnectionGrantSummary } from "@/src/connections-client";

import {
  PluginCatalogSection,
  useCatalogLoad,
} from "./plugin-catalog-section";
import { FILTER_THRESHOLD } from "./plugin-helpers";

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
  const { catalog, loading, error, reload } = useCatalogLoad(
    "github-repos",
    fetchGithubReposCatalog,
    "Could not load repositories.",
  );
  const [filter, setFilter] = useState("");

  const connected = catalog?.connected === true ? catalog : null;
  const repos = connected?.repos ?? [];
  const needle = filter.trim().toLowerCase();
  const visible =
    needle.length === 0
      ? repos
      : repos.filter(
          (repo) =>
            repo.fullName.toLowerCase().includes(needle) ||
            (repo.description?.toLowerCase().includes(needle) ?? false),
        );

  return (
    <PluginCatalogSection
      title="Repositories"
      count={repos.length}
      description="Every repo this connection can see, most recently pushed first."
      filter={{
        value: filter,
        onChange: setFilter,
        placeholder: "Filter repositories",
        show: repos.length >= FILTER_THRESHOLD,
      }}
      loading={loading && !catalog}
      error={error}
      onRetry={() => void reload()}
      disconnectedMessage={
        catalog?.connected === false ? catalog.message : undefined
      }
    >
      {connected ? (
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
                  <Text
                    variant="body"
                    weight="medium"
                    className="min-w-0 flex-1"
                    numberOfLines={1}
                  >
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
            {connected.truncated ? (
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
    </PluginCatalogSection>
  );
}
