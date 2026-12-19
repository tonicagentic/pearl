import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import { ProjectsHubBody } from "@/components/projects/projects-hub-body";
import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import { homeHubContentPaddingTop } from "@/components/ui/hub-list-padding";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { overviewGoalHref, overviewProjectHref } from "@/src/overview-ui";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/**
 * Projects or Goals on the empty home, under the nav and above the tab bar.
 */
export function HomeOverviewHub({
  page,
  onCreateProject,
  onCreateGoal,
  onPlanGoalWithPearl,
}: {
  readonly page: Extract<HomeOverviewPage, "jobs" | "goals">;
  readonly onCreateProject?: () => void;
  readonly onCreateGoal?: () => void;
  readonly onPlanGoalWithPearl?: () => void;
}) {
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = homeHubContentPaddingTop(headerHeight);
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  return (
    <View style={{ flex: 1 }}>
      {page === "jobs" ? (
        <ProjectsHubBody
          scrollable
          projectHref={overviewProjectHref}
          onCreatePress={onCreateProject}
          contentBottom={bottom}
          contentTop={top}
        />
      ) : (
        <GoalsHubBody
          scrollable
          contentBottom={bottom}
          contentTop={top}
          goalHref={overviewGoalHref}
          onCreateGoal={onCreateGoal}
          onPlanWithPearl={onPlanGoalWithPearl}
        />
      )}
      <HubScrollTopFade height={HOME_TAB_BAR_FADE} />
    </View>
  );
}
