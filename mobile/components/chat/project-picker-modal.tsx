import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "@/components/ui/icons";

import { CreateProjectModal } from "@/components/projects/create-project-modal";
import { ProjectMark } from "@/components/project-mark";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

/** Sheet to pick or create a project (Plan mode, Computer, chat actions). */
export function ProjectPickerModal({
  open,
  onClose,
  onSelect,
  description = "Plan mode writes into a project. Pick an existing one or create a new project for this chat.",
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSelect: (project: {
    readonly id: string;
    readonly name: string;
  }) => void;
  readonly description?: string;
}) {
  const queryClient = useQueryClient();
  const [projects, setProjects] = useState<readonly ProjectDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowCreate(false);
    setLoading(true);
    void queryClient
      .ensureQueryData({
        queryKey: queryKeys.projects,
        queryFn: fetchProjects,
        staleTime: DOMAIN_LIST_STALE_MS,
      })
      .then((rows) => setProjects(rows))
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load projects.",
        );
      })
      .finally(() => setLoading(false));
  }, [open, queryClient]);

  return (
    <>
      <PlatformSheet
        open={open}
        onClose={onClose}
        title="Choose a project"
        snapPoints={["half", "full"]}
      >
        <View className="gap-3 pb-4">
          <Text variant="secondary">{description}</Text>

          {error ? (
            <Text variant="secondary" tone="destructive">
              {error}
            </Text>
          ) : null}

          {loading ? (
            <View className="items-center py-8">
              <ActivityIndicator />
            </View>
          ) : (
            <View className="gap-1">
              {projects.length === 0 ? (
                <Text variant="secondary" className="py-2">
                  No projects yet. Create one below.
                </Text>
              ) : (
                projects.map((project) => (
                  <Pressable
                    key={project.id}
                    accessibilityRole="button"
                    className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 py-2 active:bg-muted/50"
                    onPress={() => {
                      onSelect({ id: project.id, name: project.name });
                      onClose();
                    }}
                  >
                    <ProjectMark
                      name={project.name}
                      iconKey={project.iconKey}
                      color={project.color}
                      size="sm"
                    />
                    <Text
                      variant="body"
                      weight="medium"
                      className="min-w-0 flex-1"
                      numberOfLines={1}
                    >
                      {project.name}
                    </Text>
                  </Pressable>
                ))
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New project"
                className="mt-2 min-h-12 flex-row items-center gap-3 rounded-lg border border-border/60 px-3 active:bg-muted/40"
                onPress={() => setShowCreate(true)}
              >
                <View className="h-7 w-7 items-center justify-center rounded-lg bg-muted/60">
                  <Icon as={PlusIcon} className="size-4 text-foreground" />
                </View>
                <Text variant="body" weight="medium">
                  New project
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </PlatformSheet>

      <CreateProjectModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={(project) => {
          setShowCreate(false);
          onSelect({ id: project.id, name: project.name });
          onClose();
        }}
      />
    </>
  );
}
