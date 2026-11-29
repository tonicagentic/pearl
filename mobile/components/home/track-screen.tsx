import {
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { NotesHubBody } from "@/components/notes/notes-hub-body";
import { ProjectMark } from "@/components/project-mark";
import { TasksHubBody } from "@/components/tasks/tasks-hub-body";
import { Text } from "@/components/ui/text";
import { ProjectLabelChip } from "@/components/workspaces/project-label-chip";
import { useAuth } from "@/src/auth";
import { useNetworkStatus } from "@/src/network-status";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  firstNameFrom,
  overviewDateLabel,
  overviewGreeting,
  overviewProjectHref,
  overviewProjectsLead,
} from "@/src/overview-ui";
import { cn } from "@/lib/utils";

type TrackTab = "tasks" | "projects" | "goals" | "notes";

const TRACK_TABS: readonly {
  readonly key: TrackTab;
  readonly label: string;
}[] = [
  { key: "tasks", label: "Tasks" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
  { key: "notes", label: "Notes" },
];

/**
 * Empty new-chat welcome: greeting + Tasks / Projects / Goals / Notes panels.
 */
export function ChatEmptyOverview() {
  return <TrackScreen variant="welcome" />;
}

/**
 * Overview body used as the chat empty Welcome and (in tests) as a page.
 */
export function TrackScreen({
  variant = "page",
}: {
  readonly variant?: "page" | "welcome";
} = {}) {
  const { offline } = useNetworkStatus();
  const { viewerName } = useAuth();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const [tab, setTab] = useState<TrackTab>("tasks");
  const welcome = variant === "welcome";
  const welcomeTopPad =
    headerHeight > 0 ? headerHeight + 8 : insets.top + 52;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
  });

  const refetchProjects = projectsQuery.refetch;

  useFocusEffect(
    useCallback(() => {
      void refetchProjects();
    }, [refetchProjects]),
  );

  const projects = useMemo(() => {
    return [...(projectsQuery.data ?? [])].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  }, [projectsQuery.data]);

  const projectsLoading =
    tab === "projects" && projectsQuery.isPending && !projectsQuery.data;

  const bannerError =
    tab === "projects" && showQueryErrorBanner(offline, projectsQuery.error)
      ? projectsQuery.error
      : null;

  const clock = useMemo(() => new Date(), []);
  const greeting = overviewGreeting(clock, firstNameFrom(viewerName));
  const dateLabel = overviewDateLabel(clock);
  const projectsLead = overviewProjectsLead(projects.length);

  const body = (
    <>
      <View className="mb-4">
        <Text variant="title">{greeting}</Text>
        <Text variant="secondary" className="mt-1">
          {dateLabel}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mb-3"
        contentContainerClassName="flex-row items-center gap-1.5"
      >
        {TRACK_TABS.map(({ key, label }) => {
          const selected = tab === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5",
                selected
                  ? "border border-border/50 bg-muted"
                  : "border border-transparent",
              )}
              onPress={() => setTab(key)}
            >
              <Text
                className={cn(
                  "text-sm font-medium",
                  selected ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {bannerError ? (
        <Pressable
          accessibilityRole="button"
          className="mb-4 rounded-2xl bg-destructive/10 px-4 py-3"
          onPress={() => {
            void projectsQuery.refetch();
          }}
        >
          <Text variant="secondary" tone="destructive">
            {queryErrorMessage(bannerError, "Failed to load Overview.")}
          </Text>
          <Text
            variant="caption"
            tone="destructive"
            className="mt-1 opacity-80"
          >
            Tap to retry
          </Text>
        </Pressable>
      ) : null}

      {tab === "tasks" ? <TasksHubBody inlineLists /> : null}

      {tab === "projects" ? (
        projectsLoading ? (
          <ActivityIndicator color={placeholderColor ?? undefined} />
        ) : (
          <OverviewBeat
            lead={projectsLead}
            onPress={() => router.navigate("/workspaces")}
          >
            {projects.map((project) => (
              <ProjectPreviewRow key={project.id} project={project} />
            ))}
          </OverviewBeat>
        )
      ) : null}

      {tab === "goals" ? <GoalsHubBody /> : null}

      {tab === "notes" ? <NotesHubBody /> : null}
    </>
  );

  if (welcome) {
    return (
      <View
        className="w-full px-5"
        style={{
          paddingTop: welcomeTopPad,
          paddingBottom: 8,
        }}
      >
        {body}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor }}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="px-5 pt-1"
        contentContainerStyle={{ paddingBottom: 32 }}
        contentInsetAdjustmentBehavior="automatic"
      >
        {body}
      </ScrollView>
    </View>
  );
}

function OverviewBeat({
  lead,
  onPress,
  children,
}: {
  readonly lead: string;
  readonly onPress?: () => void;
  readonly children?: ReactNode;
}) {
  const hasChildren = Array.isArray(children)
    ? children.length > 0
    : children != null && children !== false;

  return (
    <View className="mb-3 overflow-hidden rounded-2xl border border-border/40 bg-muted/30 px-4 py-3.5">
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={lead}
          onPress={onPress}
        >
          <Text variant="body" weight="medium">
            {lead}
          </Text>
        </Pressable>
      ) : (
        <Text variant="body" weight="medium">
          {lead}
        </Text>
      )}
      {hasChildren ? <View className="mt-2">{children}</View> : null}
    </View>
  );
}

function ProjectPreviewRow({
  project,
}: {
  readonly project: ProjectDto;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={project.name}
      className="min-h-12 flex-row items-center gap-3 py-2.5 active:opacity-80"
      onPress={() => router.push(overviewProjectHref(project.id))}
    >
      <ProjectMark name={project.name} />
      <View className="min-w-0 flex-1">
        <Text variant="body" weight="medium" numberOfLines={1}>
          {project.name}
        </Text>
        {project.labels.length > 0 ? (
          <View className="mt-1.5 flex-row flex-wrap gap-1.5">
            {project.labels.map((label) => (
              <ProjectLabelChip key={label.id} label={label} />
            ))}
          </View>
        ) : project.instructions.trim() ? (
          <Text variant="secondary" className="mt-0.5" numberOfLines={1}>
            {project.instructions.trim()}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
