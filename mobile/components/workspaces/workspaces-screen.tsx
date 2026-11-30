import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { LegendList } from "@legendapp/list/react-native";
import { FolderIcon, PlusIcon } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { CreateProjectModal } from "@/components/workspaces/create-project-modal";
import { ProjectListRow } from "@/components/workspaces/project-list-row";
import { groupProjectsByStatus } from "@/components/workspaces/project-list-sections";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { useStackSearch } from "@/src/use-stack-search";

type ListRow =
  | { readonly type: "section"; readonly id: string; readonly label: string }
  | { readonly type: "project"; readonly project: ProjectDto }
  | { readonly type: "empty-section"; readonly id: string; readonly label: string };

/** Lists projects grouped by status with mark + task progress. */
export function WorkspacesScreen() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const [showForm, setShowForm] = useState(false);
  const search = useStackSearch();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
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
    if (!search.active) return all;
    return all.filter((project) =>
      search.matches(project.name, project.instructions),
    );
  }, [projects, search.active, search.matches]);

  const rows = useMemo((): readonly ListRow[] => {
    const sections = groupProjectsByStatus(filtered);
    const out: ListRow[] = [];
    for (const section of sections) {
      if (section.projects.length === 0) {
        if (search.active) continue;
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
  }, [filtered, search.active]);

  const openComposer = useCallback(() => setShowForm(true), []);
  const isEmpty = (projects?.length ?? 0) === 0 && !projectsQuery.isPending;

  return (
    <ScreenChrome
      title="Projects"
      leading="drawer"
      actions={[
        {
          label: "New workspace",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: openComposer,
        },
      ]}
      search={{
        placeholder: "Search workspaces",
        hideWhenScrolling: true,
        autoCapitalize: "none",
        onChangeText: search.onChangeText,
        onCancelButtonPress: search.onCancelButtonPress,
      }}
    >
      <View style={{ flex: 1, backgroundColor }}>
        {showError ? (
          <RetryBanner
            className="mx-5 my-3"
            message={queryErrorMessage(
              projectsQuery.error,
              "Failed to load workspaces.",
            )}
            onPress={() => void projectsQuery.refetch()}
          />
        ) : null}

        {projects === null && projectsQuery.isPending ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : isEmpty && !search.active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New workspace"
            className="mx-5 min-h-12 flex-row items-center gap-3 py-3 active:opacity-80"
            onPress={openComposer}
          >
            <View className="size-8 items-center justify-center rounded-lg bg-muted">
              <Icon as={FolderIcon} className="size-4 text-muted-foreground" />
            </View>
            <View className="min-w-0 flex-1">
              <Text variant="body" weight="medium">
                New Workspace
              </Text>
              <Text variant="secondary" className="mt-0.5">
                No workspaces yet
              </Text>
            </View>
          </Pressable>
        ) : (
          <LegendList
            className="flex-1 px-5"
            data={rows}
            keyExtractor={(row) =>
              row.type === "project"
                ? row.project.id
                : `${row.type}:${row.id}`
            }
            getItemType={(row) => row.type}
            estimatedItemSize={52}
            recycleItems
            contentContainerStyle={{
              paddingBottom: hubListContentBottom({ withFab: false }),
              paddingTop: 8,
            }}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              search.active ? (
                <View className="py-8">
                  <Text variant="secondary">No workspaces match</Text>
                </View>
              ) : null
            }
            renderItem={({ item }) => {
              if (item.type === "section") {
                return (
                  <SectionLabel className="pb-1.5 pt-5">
                    {item.label}
                  </SectionLabel>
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
              return <ProjectListRow project={item.project} />;
            }}
          />
        )}
      </View>

      <CreateProjectModal
        open={showForm}
        onClose={() => setShowForm(false)}
        onCreated={(project) => {
          setShowForm(false);
          queryClient.setQueryData<readonly ProjectDto[]>(
            queryKeys.projects,
            (current) =>
              current
                ? [project, ...current.filter((row) => row.id !== project.id)]
                : [project],
          );
          void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
          router.push(`/workspaces/projects/${encodeURIComponent(project.id)}`);
        }}
      />
    </ScreenChrome>
  );
}
