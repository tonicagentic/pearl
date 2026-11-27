import { useCallback, useMemo, useState } from "react";
import { router, usePathname } from "expo-router";
import { FolderIcon } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  DrawerLinkRow,
  DrawerSectionLabel,
  isDrawerHrefActive,
} from "@/components/navigation/drawer-rows";
import { projectMarkFor } from "@/components/project-mark";
import { CreateProjectModal } from "@/components/workspaces/create-project-modal";
import { useAuth } from "@/src/auth";
import { drawerProjectHref } from "@/src/overview-ui";
import {
  fetchProjects,
  type ProjectDto,
} from "@/src/projects-client";
import { queryKeys } from "@/src/query-client";

/** Projects section: + create, All projects, per-project rows. */
export function DrawerProjectsSection({
  closeDrawer,
  onNavigate,
}: {
  readonly closeDrawer: () => void;
  readonly onNavigate: (href: string) => void;
}) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { isAnonymous } = useAuth();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
  });
  const drawerProjects = useMemo(
    () =>
      [...(projectsQuery.data ?? [])].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    [projectsQuery.data],
  );

  const openCreateProject = useCallback(() => {
    if (isAnonymous) {
      closeDrawer();
      requestAnimationFrame(() => {
        router.push("/sign-in");
      });
      return;
    }
    setCreateProjectOpen(true);
  }, [closeDrawer, isAnonymous]);

  return (
    <>
      <DrawerSectionLabel
        actionLabel="+"
        actionAccessibilityLabel="New project"
        onActionPress={openCreateProject}
      >
        Projects
      </DrawerSectionLabel>
      <DrawerLinkRow
        label="All projects"
        icon={FolderIcon}
        onPress={() => onNavigate("/workspaces")}
        selected={
          isDrawerHrefActive(pathname, "/workspaces") &&
          !pathname.includes("/workspaces/projects/")
        }
      />
      {drawerProjects.map((project) => {
        const href = `/workspaces/projects/${encodeURIComponent(project.id)}`;
        return (
          <DrawerLinkRow
            key={project.id}
            label={project.name}
            icon={projectMarkFor(project.name).icon}
            onPress={() => onNavigate(drawerProjectHref(project.id))}
            selected={isDrawerHrefActive(pathname, href)}
          />
        );
      })}
      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreated={(project: ProjectDto) => {
          setCreateProjectOpen(false);
          queryClient.setQueryData<readonly ProjectDto[]>(
            queryKeys.projects,
            (current) =>
              current
                ? [project, ...current.filter((row) => row.id !== project.id)]
                : [project],
          );
          void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
          closeDrawer();
          requestAnimationFrame(() => {
            router.navigate(drawerProjectHref(project.id) as never);
          });
        }}
      />
    </>
  );
}
