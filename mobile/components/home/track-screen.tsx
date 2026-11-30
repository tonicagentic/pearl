import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { TodayHubBody } from "@/components/home/today-hub-body";
import { TasksHubBody } from "@/components/tasks/tasks-hub-body";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { ProjectsHubBody } from "@/components/projects/projects-hub-body";
import { overviewProjectHref } from "@/src/overview-ui";

type TrackTab = "today" | "projects" | "goals" | "tasks";

const TRACK_TABS: readonly PillSubnavTab<TrackTab>[] = [
  { key: "today", label: "Today" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
  { key: "tasks", label: "Tasks" },
];

/**
 * Empty new-chat welcome: Today / Projects / Goals / Tasks panels.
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
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const [tab, setTab] = useState<TrackTab>("today");
  const welcome = variant === "welcome";
  const welcomeTopPad =
    headerHeight > 0 ? headerHeight + 8 : insets.top + 52;

  const body = (
    <>
      <HorizontalPillSubnav
        tabs={TRACK_TABS}
        value={tab}
        onChange={setTab}
      />

      {tab === "today" ? <TodayHubBody /> : null}

      {tab === "projects" ? (
        <ProjectsHubBody projectHref={overviewProjectHref} />
      ) : null}

      {tab === "goals" ? <GoalsHubBody /> : null}

      {tab === "tasks" ? <TasksHubBody inlineLists /> : null}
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
