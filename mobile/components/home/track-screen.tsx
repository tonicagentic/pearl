import { useCallback } from "react";
import { View } from "react-native";
import { usePathname } from "expo-router";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import { useCSSVariable } from "uniwind";

import { HomeMoreView } from "@/components/home/home-more-view";
import { HomeOverviewHub } from "@/components/home/home-overview-hub";
import {
  HomeOverviewProvider,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import {
  HOME_TAB_BAR_ROW,
  HomeTabBar,
  tabBarInsetForPath,
} from "@/components/home/home-tab-bar";
import {
  JobExamplesWelcome,
  NewChatWelcome,
} from "@/components/home/home-new-chat-welcome";

function useSendEmptyStatePrompt(): (prompt: string) => void {
  const aui = useAui();
  return useCallback(
    (prompt: string) => {
      aui.composer.setText(prompt);
      aui.composer.send();
    },
    [aui],
  );
}

function usePrefillEmptyStatePrompt(): (prompt: string) => void {
  const aui = useAui();
  return useCallback(
    (prompt: string) => {
      aui.composer.setText(prompt);
    },
    [aui],
  );
}

/** Quick chat empty state inside the thread. Hubs live beside the thread. */
export function ChatEmptyOverview() {
  const pathname = usePathname();
  const prefillPrompt = usePrefillEmptyStatePrompt();
  const composerText = useAuiState((s) => s.composer.text);
  // Composer (~72–88) plus the tab row when on Home.
  return (
    <NewChatWelcome
      bottomInset={tabBarInsetForPath(pathname) + 88}
      composerHasText={composerText.trim().length > 0}
      onPrefillPrompt={prefillPrompt}
    />
  );
}

/** Durable job chat empty state: only persistent Job prompt examples. */
export function DurableJobEmptyOverview() {
  const sendPrompt = useSendEmptyStatePrompt();
  return <JobExamplesWelcome bottomInset={88} onSendPrompt={sendPrompt} />;
}

/**
 * Standalone empty home (tests): New chat greeting, Agents, or Goals,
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
  if (page === "jobs" || page === "goals") {
    return <HomeOverviewHub page={page} />;
  }
  if (page === "more") return <HomeMoreView />;
  return <NewChatWelcome bottomInset={HOME_TAB_BAR_ROW + 16} />;
}
