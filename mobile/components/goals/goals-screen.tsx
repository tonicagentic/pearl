import { useCallback, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { startGoalChat } from "@/src/start-goal-chat";

/** Goals hub: tracking list. New goal opens a direct creation sheet with chat planning as a secondary option. */
export function GoalsScreen() {
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const [createOpen, setCreateOpen] = useState(false);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const openCreateGoal = useCallback(() => {
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setCreateOpen(true);
  }, [isAnonymous]);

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
          onPress: openCreateGoal,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <GoalsHubBody
          scrollable
          onCreateGoal={openCreateGoal}
          onPlanWithPearl={openGoalChat}
        />
      </View>
      <CreateGoalModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onPlanWithPearl={openGoalChat}
      />
    </ScreenChrome>
  );
}
