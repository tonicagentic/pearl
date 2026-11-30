import { useCallback, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { CreateProjectModal } from "@/components/workspaces/create-project-modal";
import { ProjectsHubBody } from "@/components/workspaces/projects-hub-body";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import type { ProjectDto } from "@/src/projects-client";
import { queryKeys } from "@/src/query-client";
import { drawerProjectHref } from "@/src/overview-ui";
import { useStackSearch } from "@/src/use-stack-search";

/** Drawer Projects screen — chrome + shared hub body. */
export function WorkspacesScreen() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const search = useStackSearch();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const openComposer = useCallback(() => setShowForm(true), []);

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
        <ProjectsHubBody
          scrollable
          searchActive={search.active}
          searchQuery={search.query}
          projectHref={drawerProjectHref}
          onCreatePress={openComposer}
          contentBottom={hubListContentBottom({ withFab: false })}
        />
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
