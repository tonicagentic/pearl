import { useCallback } from "react";
import { View } from "react-native";
import { PlusIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { startGoalChat } from "@/src/start-goal-chat";

/** Goals hub: tracking list. New goal starts a chat from the header. */
export function GoalsScreen() {
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const openGoalChat = useCallback(() => {
    startGoalChat({
      isAnonymous,
      startNewChatWithMessage,
      notifyChatSelectedFromDrawer:
        drawer?.notifyChatSelectedFromDrawer ??
        (() => {
          /* drawer optional outside shell */
        }),
    });
  }, [drawer?.notifyChatSelectedFromDrawer, isAnonymous, startNewChatWithMessage]);

  return (
    <ScreenChrome
      title="Goals"
      leading="drawer"
      actions={[
        {
          label: "New goal",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: openGoalChat,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <GoalsHubBody scrollable />
      </View>
    </ScreenChrome>
  );
}
