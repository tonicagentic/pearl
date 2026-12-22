import { useCallback, useMemo } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useIsFocused } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ProjectListRow } from "@/components/projects/project-list-row";
import { groupProjectsByStatus } from "@/components/projects/project-list-sections";
import { ErrorState } from "@/components/ui/error-state";
import { HubEmptyIcon, HubEmptyState } from "@/components/ui/hub-empty-state";
import { ProjectsNavIcon } from "@/components/ui/icons";
import {
  hubScrollInsetAdjustment,
  hubListContentBottom,
} from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { overviewProjectHref } from "@/src/overview-ui";

type ListRow =
  | { readonly type: "section"; readonly id: string; readonly label: string }
  | { readonly type: "project"; readonly project: ProjectDto };

/**
 * Shared Projects hub body (status sections + mark + progress).
 * Used by the drawer Projects screen (also reachable from More).
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function ProjectsHubBody({
  scrollable = false,
  projectHref = overviewProjectHref,
  onCreatePress,
  contentBottom,
  contentTop,
}: {
  readonly scrollable?: boolean;
  readonly projectHref?: (projectId: string) => string;
  readonly onCreatePress?: () => void;
  readonly contentBottom?: number;
  /** Home overview: pad list content so rows scroll under the nav fade. */
  readonly contentTop?: number;
} = {}) {
  const { offline } = useNetworkStatus();
  const focused = useIsFocused();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: focused,
  });

  const projects = projectsQuery.data ?? null;
  const showError = showQueryErrorBanner(offline, projectsQuery.error);

  const rows = useMemo((): readonly ListRow[] => {
    const sections = groupProjectsByStatus(projects ?? []);
    const out: ListRow[] = [];
    for (const section of sections) {
      if (section.projects.length === 0) continue;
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
  }, [projects]);

  const showOfflineEmpty =
    offline && projects === null && !projectsQuery.isFetching;
  const isEmpty = projects !== null && projects.length === 0;

  const renderRow = useCallback(
    ({ item, index }: { readonly item: ListRow; readonly index: number }) => {
      if (item.type === "section") {
        const priorSection = rows
          .slice(0, index)
          .some((r) => r.type === "section");
        const sectionTop =
          contentTop != null && !priorSection ? "pt-1" : "pt-5";
        return (
          <SectionLabel className={`pb-1.5 ${sectionTop}`}>
            {item.label}
          </SectionLabel>
        );
      }
      return (
        <ProjectListRow
          project={item.project}
          href={projectHref(item.project.id)}
        />
      );
    },
    [contentTop, projectHref, rows],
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

  if (isEmpty) {
    const emptyContent = (
      <>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
        <HubEmptyState
          graphic={<HubEmptyIcon icon={ProjectsNavIcon} />}
          title="No projects yet"
          description="Keep related chats, tasks, and documents together with shared instructions for Pearl."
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
            paddingTop: contentTop,
            paddingBottom:
              contentBottom ?? hubListContentBottom({ withFab: false }),
          }}
          contentInsetAdjustmentBehavior={hubScrollInsetAdjustment(
            contentTop,
          )}
          showsVerticalScrollIndicator={false}
        >
          {emptyContent}
        </ScrollView>
      );
    }

    return <View>{emptyContent}</View>;
  }

  if (scrollable) {
    const listHeader =
      contentTop != null ? (
        <>
          <OfflineBanner compact />
          {banner}
        </>
      ) : null;
    return (
      <View className="flex-1">
        {contentTop == null ? (
          <>
            <OfflineBanner compact />
            {banner}
          </>
        ) : null}
        <LegendList
          className="flex-1 px-5"
          data={rows}
          keyExtractor={(row) =>
            row.type === "project" ? row.project.id : `${row.type}:${row.id}`
          }
          getItemType={(row) => row.type}
          estimatedItemSize={52}
          recycleItems
          ListHeaderComponent={listHeader ?? undefined}
          contentContainerStyle={{
            paddingBottom:
              contentBottom ?? hubListContentBottom({ withFab: false }),
            paddingTop: contentTop ?? 8,
          }}
          contentInsetAdjustmentBehavior={hubScrollInsetAdjustment(
            contentTop,
          )}
          keyboardShouldPersistTaps="handled"
          renderItem={renderRow}
        />
      </View>
    );
  }

  return (
    <View>
      <OfflineBanner compact className="px-0" />
      {banner}
      {rows.map((row, index) => (
        <View
          key={
            row.type === "project" ? row.project.id : `${row.type}:${row.id}`
          }
        >
          {renderRow({ item: row, index })}
        </View>
      ))}
    </View>
  );
}
