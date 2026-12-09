import { View } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AgentsHubBody } from "@/components/home/agents-hub-body";
import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { overviewGoalHref, overviewSpecialistHref } from "@/src/overview-ui";

/**
 * Agents or Goals on the empty home, under the nav and above the tab bar.
 */
export function HomeOverviewHub({
  page,
}: {
  readonly page: Extract<HomeOverviewPage, "agents" | "goals">;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight > 0 ? headerHeight + 8 : insets.top + 52;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  return (
    <View style={{ flex: 1, paddingTop: top }}>
      {page === "agents" ? (
        <AgentsHubBody
          scrollable
          contentBottom={bottom}
          specialistHref={overviewSpecialistHref}
          showAddFab={false}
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
