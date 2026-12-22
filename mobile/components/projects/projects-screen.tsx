import { useCallback, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "@/components/ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { BOTTOM_CHROME_FADE } from "@/components/navigation/native-tab-layout";
import { CreateProjectModal } from "@/components/projects/create-project-modal";
import { ProjectsHubBody } from "@/components/projects/projects-hub-body";
import {
  hubContentPaddingTop,
  hubListContentBottom,
} from "@/components/ui/hub-list-padding";
import { isTempId } from "@/src/offline-mutation-queue";
import type { ProjectDto } from "@/src/projects-client";
import { queryKeys } from "@/src/query-client";
import { overviewProjectHref } from "@/src/overview-ui";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/** Projects screen — chrome + shared hub body. */
export function ProjectsScreen({
  leading = "drawer",
  projectHref = overviewProjectHref,
}: {
  readonly leading?: "drawer" | "back";
  readonly projectHref?: (id: string) => string;
} = {}) {
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const [showForm, setShowForm] = useState(false);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const openComposer = useCallback(() => setShowForm(true), []);

  return (
    <ScreenChrome
      title="Projects"
      leading={leading}
      actions={[
        {
          label: "New project",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: openComposer,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <ProjectsHubBody
          scrollable
          projectHref={projectHref}
          onCreatePress={openComposer}
          contentTop={hubContentPaddingTop(headerHeight)}
          contentBottom={hubListContentBottom({ withFab: false })}
        />
        <HubScrollTopFade height={BOTTOM_CHROME_FADE} />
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
          if (!isTempId(project.id)) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
          }
          router.push(projectHref(project.id) as never);
        }}
      />
    </ScreenChrome>
  );
}
