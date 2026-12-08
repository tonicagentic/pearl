import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { HomeMoreView } from "@/components/home/home-more-view";
import { HomeOverviewHub } from "@/components/home/home-overview-hub";
import { HomeOverviewProvider, useHomeOverview } from "@/components/home/home-overview-context";
import { HOME_TAB_BAR_ROW, HomeTabBar } from "@/components/home/home-tab-bar";
import { NewChatWelcome } from "@/components/home/home-new-chat-welcome";

/** Empty-chat welcome inside the thread. Hubs live beside the thread. */
export function ChatEmptyOverview() {
  // Composer (~72) plus the tab row, so the greeting sits above both.
  return <NewChatWelcome bottomInset={HOME_TAB_BAR_ROW + 88} />;
}

/**
 * Standalone empty home (tests): New chat greeting, Projects, or Goals,
 * with the bottom tab bar.
 */
export function TrackScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <HomeOverviewProvider>
      <View style={{ flex: 1, backgroundColor }}>
        <TrackBody />
        <HomeTabBar />
      </View>
    </HomeOverviewProvider>
  );
}

function TrackBody() {
  const { page } = useHomeOverview();
  if (page === "projects" || page === "goals") {
    return <HomeOverviewHub page={page} />;
  }
  if (page === "more") return <HomeMoreView />;
  return <NewChatWelcome bottomInset={HOME_TAB_BAR_ROW + 16} />;
}
