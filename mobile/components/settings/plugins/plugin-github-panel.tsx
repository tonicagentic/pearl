import { useState } from "react";
import * as Linking from "expo-linking";
import { Pressable, StyleSheet, View } from "react-native";
import { ExternalLinkIcon } from "@/components/ui/icons";

import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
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
    <View className="gap-5">
      <Section title="Organizations">
        {github.orgs.length > 0 ? (
          <View className="flex-row flex-wrap gap-2 px-4 py-3.5">
            {github.orgs.map((org) => (
              <Badge key={org} label={org} tone="default" />
            ))}
          </View>
        ) : (
          <View className="px-4 py-3.5">
            <Text variant="secondary" tone="muted">
              No organizations visible to this connection. Approve org access in
              Authorized OAuth Apps on GitHub if you need them.
            </Text>
          </View>
        )}
      </Section>

      <GithubReposCatalogSection />

      {github.repos.length > 0 ? (
        <Section title="Pinned repositories">
          {github.repos.map((repo, index) => (
            <View key={repo.fullName}>
              {index > 0 ? (
                <View
                  className="ml-4 bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
              ) : null}
              <View className="flex-row items-center justify-between gap-3 px-4 py-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="body" weight="medium" numberOfLines={1}>
                    {repo.fullName}
                  </Text>
                  {!repo.canPush && repo.blockedReason ? (
                    <Text variant="caption" tone="muted">
                      {repo.blockedReason}
                    </Text>
                  ) : null}
                </View>
                <Badge
                  label={repo.canPush ? "Can push" : "Blocked"}
                  tone={repo.canPush ? "success" : "warning"}
                />
              </View>
            </View>
          ))}
        </Section>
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
      description="Most recently updated repositories Pearl can access."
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
          <View>
            {visible.map((repo, index) => (
              <View key={repo.fullName}>
                {index > 0 ? (
                  <View
                    className="bg-border"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL(repo.htmlUrl)}
                  className="flex-row items-center gap-3 py-3 active:opacity-70"
                >
                  <View className="min-w-0 flex-1 gap-0.5">
                    <View className="flex-row items-center gap-2">
                      <Text
                        variant="body"
                        weight="medium"
                        className="min-w-0 shrink"
                        numberOfLines={1}
                      >
                        {repo.fullName}
                      </Text>
                      <Badge
                        label={repo.private ? "Private" : "Public"}
                        tone="muted"
                      />
                    </View>
                    {repo.description ? (
                      <Text variant="secondary" tone="muted" numberOfLines={2}>
                        {repo.description}
                      </Text>
                    ) : null}
                  </View>
                  <Icon
                    as={ExternalLinkIcon}
                    className="size-3.5 text-muted-foreground"
                  />
                </Pressable>
              </View>
            ))}
            {connected.truncated ? (
              <Text variant="caption" tone="muted" className="pt-2">
                Showing the first {repos.length} repositories.
              </Text>
            ) : null}
          </View>
        ) : (
          <Text variant="secondary" tone="muted">
            {needle
              ? "No repositories match that filter."
              : "No repositories visible yet. Reconnect GitHub if this looks wrong."}
          </Text>
        )
      ) : null}
    </PluginCatalogSection>
  );
}
