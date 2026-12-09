import { useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import { FolderIcon } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ProjectListRow } from "@/components/projects/project-list-row";
import { groupProjectsByStatus } from "@/components/projects/project-list-sections";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { drawerProjectHref } from "@/src/overview-ui";

type ListRow =
  | { readonly type: "section"; readonly id: string; readonly label: string }
  | { readonly type: "project"; readonly project: ProjectDto }
  | {
      readonly type: "empty-section";
      readonly id: string;
      readonly label: string;
    };

/**
 * Shared Projects hub body (status sections + mark + progress).
 * Used by the drawer Projects screen and the home empty-chat Projects tab.
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function ProjectsHubBody({
  scrollable = false,
  searchQuery = "",
  searchActive = false,
  projectHref = drawerProjectHref,
  onCreatePress,
  contentBottom,
}: {
  readonly scrollable?: boolean;
  readonly searchQuery?: string;
  readonly searchActive?: boolean;
  readonly projectHref?: (projectId: string) => string;
  readonly onCreatePress?: () => void;
  readonly contentBottom?: number;
} = {}) {
  const { offline } = useNetworkStatus();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  useFocusEffect(
    useCallback(() => {
      void projectsQuery.refetch();
    }, [projectsQuery.refetch]),
  );

  const projects = projectsQuery.data ?? null;
  const showError = showQueryErrorBanner(offline, projectsQuery.error);

  const filtered = useMemo(() => {
    const all = projects ?? [];
    if (!searchActive) return all;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (project) =>
        project.name.toLowerCase().includes(q) ||
        project.instructions.toLowerCase().includes(q),
    );
  }, [projects, searchActive, searchQuery]);

  const rows = useMemo((): readonly ListRow[] => {
    const sections = groupProjectsByStatus(filtered);
    const out: ListRow[] = [];
    for (const section of sections) {
      if (section.projects.length === 0) {
        if (searchActive) continue;
        out.push({
          type: "empty-section",
          id: section.id,
          label: section.label,
        });
        continue;
      }
      out.push({
        type: "section",
        id: section.id,
        label: section.label,
      });
      for (const project of section.projects) {
        out.push({ type: "project", project });
      }
    }
    return out;
  }, [filtered, searchActive]);

  const isEmpty = (projects?.length ?? 0) === 0 && !projectsQuery.isPending;

  const renderRow = useCallback(
    ({ item }: { readonly item: ListRow }) => {
      if (item.type === "section") {
        return (
          <SectionLabel className="pb-1.5 pt-5">{item.label}</SectionLabel>
        );
      }
      if (item.type === "empty-section") {
        return (
          <View className="pb-1 pt-5">
            <SectionLabel className="mb-2">{item.label}</SectionLabel>
            <Text variant="secondary">None yet</Text>
          </View>
        );
      }
      return (
        <ProjectListRow
          project={item.project}
          href={projectHref(item.project.id)}
        />
      );
    },
    [projectHref],
  );

  const banner = showError ? (
    <RetryBanner
      className={scrollable ? "mx-5 my-3" : "mb-3"}
      message={queryErrorMessage(
        projectsQuery.error,
        "Failed to load projects.",
      )}
      onPress={() => void projectsQuery.refetch()}
    />
  ) : null;

  if (projects === null && projectsQuery.isPending) {
    return (
      <View className={scrollable ? "flex-1 items-center justify-center" : "py-6"}>
        {banner}
        <ActivityIndicator color={placeholderColor ?? undefined} />
      </View>
    );
  }

  if (isEmpty && !searchActive) {
    return (
      <View>
        {banner}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New project"
          className={`min-h-12 flex-row items-center gap-3 py-3 active:opacity-80 ${scrollable ? "mx-5" : ""}`}
          onPress={onCreatePress}
          disabled={!onCreatePress}
        >
          <View className="size-8 items-center justify-center rounded-lg bg-muted">
            <Icon as={FolderIcon} className="size-4 text-muted-foreground" />
          </View>
          <View className="min-w-0 flex-1">
            <Text variant="body" weight="medium">
              New Project
            </Text>
            <Text variant="secondary" className="mt-0.5">
              No projects yet
            </Text>
          </View>
        </Pressable>
      </View>
    );
  }

  if (scrollable) {
    return (
      <View className="flex-1">
        {banner}
        <LegendList
          className="flex-1 px-5"
          data={rows}
          keyExtractor={(row) =>
            row.type === "project" ? row.project.id : `${row.type}:${row.id}`
          }
          getItemType={(row) => row.type}
          estimatedItemSize={52}
          recycleItems
          contentContainerStyle={{
            paddingBottom:
              contentBottom ?? hubListContentBottom({ withFab: false }),
            paddingTop: 8,
          }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            searchActive ? (
              <View className="py-8">
                <Text variant="secondary">No projects match</Text>
              </View>
            ) : null
          }
          renderItem={renderRow}
        />
      </View>
    );
  }

  return (
    <View>
      {banner}
      {rows.length === 0 && searchActive ? (
        <View className="py-8">
          <Text variant="secondary">No projects match</Text>
        </View>
      ) : (
        rows.map((row) => (
          <View
            key={
              row.type === "project" ? row.project.id : `${row.type}:${row.id}`
            }
          >
            {renderRow({ item: row })}
          </View>
        ))
      )}
    </View>
  );
}
