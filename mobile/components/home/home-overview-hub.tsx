import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FeedHubBody } from "@/components/feed/feed-hub-body";
import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { overviewGoalHref } from "@/src/overview-ui";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/**
 * Feed or Goals on the empty home, under the nav and above the tab bar.
 */
export function HomeOverviewHub({
  page,
}: {
  readonly page: Extract<HomeOverviewPage, "feed" | "goals">;
}) {
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight + 8;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  return (
    <View style={{ flex: 1, paddingTop: top }}>
      {page === "feed" ? (
        <FeedHubBody scrollable contentBottom={bottom} />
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