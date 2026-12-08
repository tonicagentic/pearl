import { View } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { ProjectsHubBody } from "@/components/projects/projects-hub-body";
import { overviewGoalHref, overviewProjectHref } from "@/src/overview-ui";

/**
 * Projects or Goals on the empty home, under the nav and above the tab bar.
 */
export function HomeOverviewHub({
  page,
  onCreateProject,
}: {
  readonly page: Extract<HomeOverviewPage, "projects" | "goals">;
  readonly onCreateProject?: () => void;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight > 0 ? headerHeight + 8 : insets.top + 52;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  return (
    <View style={{ flex: 1, paddingTop: top }}>
      {page === "projects" ? (
        <ProjectsHubBody
          scrollable
          projectHref={overviewProjectHref}
          onCreatePress={onCreateProject}
          contentBottom={bottom}
        />
      ) : (
        <GoalsHubBody
          scrollable
          contentBottom={bottom}
          goalHref={overviewGoalHref}
        />
      )}
    </View>
  );
}
