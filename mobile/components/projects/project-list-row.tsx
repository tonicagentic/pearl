import { memo } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";

import { ProjectMark } from "@/components/project-mark";
import { ProjectProgressIcon } from "@/components/projects/project-progress-icon";
import { Text } from "@/components/ui/text";
import type { ProjectDto } from "@/src/projects-client";
import { drawerProjectHref } from "@/src/overview-ui";

/** Compact projects-hub row: mark | name | task progress. */
export const ProjectListRow = memo(function ProjectListRow({
  project,
  href,
}: {
  readonly project: ProjectDto;
  readonly href?: string;
}) {
  const total = project.openIssueCount + project.resolvedIssueCount;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${project.name}, ${total ? `${project.resolvedIssueCount} of ${total} tasks done` : "no tasks"}`}
      className="min-h-12 flex-row items-center gap-3 py-2.5 active:opacity-80"
      onPress={() =>
        router.push((href ?? drawerProjectHref(project.id)) as never)
      }
    >
      <ProjectMark
        name={project.name}
        iconKey={project.iconKey}
        color={project.color}
      />
      <View className="min-w-0 flex-1">
        <Text variant="body" weight="medium" numberOfLines={1}>
          {project.name}
        </Text>
      </View>
      {total > 0 ? (
        <Text variant="caption" tone="muted" className="text-right tabular-nums">
          {project.resolvedIssueCount}/{total}
        </Text>
      ) : null}
      <ProjectProgressIcon
        openIssueCount={project.openIssueCount}
        resolvedIssueCount={project.resolvedIssueCount}
      />
    </Pressable>
  );
});
