import { useCallback, useDeferredValue, useMemo } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import {
  FileTextIcon,
  FolderKanbanIcon,
  SparklesIcon,
} from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ProjectListRow } from "@/components/projects/project-list-row";
import { groupProjectsByStatus } from "@/components/projects/project-list-sections";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ProjectsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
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
 * Used by the drawer Projects screen (also reachable from More).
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

  const { isStale: projectsIsStale, refetch: refetchProjects } = projectsQuery;

  useFocusEffect(
    useCallback(() => {
      if (projectsIsStale) {
        void refetchProjects();
      }
    }, [projectsIsStale, refetchProjects]),
  );

  const projects = projectsQuery.data ?? null;
  const showError = showQueryErrorBanner(offline, projectsQuery.error);
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filtered = useMemo(() => {
    const all = projects ?? [];
    if (!searchActive) return all;
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (project) =>
        project.name.toLowerCase().includes(q) ||
        project.instructions.toLowerCase().includes(q),
    );
  }, [deferredSearchQuery, projects, searchActive]);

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

  const showOfflineEmpty =
    offline && projects === null && !projectsQuery.isFetching;
  const isEmpty = projects !== null && projects.length === 0;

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

  if (showOfflineEmpty) {
    return (
      <View className={scrollable ? "flex-1 px-5 pt-2" : "py-2"}>
        <OfflineBanner compact className="px-0" />
        <ErrorState variant="offline" compact className="mt-2" />
      </View>
    );
  }

  if (projects === null && projectsQuery.isPending) {
    return (
      <View className={scrollable ? "flex-1 items-center justify-center" : "py-6"}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
        <ActivityIndicator color={placeholderColor ?? undefined} />
      </View>
    );
  }

  if (projects === null && showError) {
    return (
      <View className={scrollable ? "flex-1" : undefined}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
      </View>
    );
  }

  if (isEmpty && !searchActive) {
    const emptyContent = (
      <>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
        <HubEmptyState
          graphic={<ProjectsIllustration />}
          title="No projects yet"
          description="Dedicated workspaces for ongoing areas of your life or work, with shared context."
          points={[
            {
              icon: FolderKanbanIcon,
              text: "Keep goals, tasks, documents, and chats organized in one place.",
            },
            {
              icon: FileTextIcon,
              text: "Add shared instructions, Library files, links, and code repos.",
            },
            {
              icon: SparklesIcon,
              text: "Pearl automatically brings project context into every chat inside it.",
            },
          ]}
          action={
            onCreatePress
              ? { label: "New project", onPress: onCreatePress }
              : undefined
          }
        />
      </>
    );

    if (scrollable) {
      return (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom:
              contentBottom ?? hubListContentBottom({ withFab: false }),
          }}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
        >
          {emptyContent}
        </ScrollView>
      );
    }

    return <View>{emptyContent}</View>;
  }

  if (scrollable) {
    return (
      <View className="flex-1">
        <OfflineBanner compact />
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
              <EmptyState text="No projects match" className="px-0 py-8" />
            ) : null
          }
          renderItem={renderRow}
        />
      </View>
    );
  }

  return (
    <View>
      <OfflineBanner compact className="px-0" />
      {banner}
      {rows.length === 0 && searchActive ? (
        <EmptyState text="No projects match" className="px-0 py-8" />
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
