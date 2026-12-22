import { useCallback, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { BOTTOM_CHROME_FADE } from "@/components/navigation/native-tab-layout";
import {
  HUB_NAV_GAP,
  hubListContentBottom,
} from "@/components/ui/hub-list-padding";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { startGoalChat } from "@/src/start-goal-chat";

/** Goals hub: tracking list. New goal opens a direct creation sheet with chat planning as a secondary option. */
export function GoalsScreen({
  leading = "drawer",
  onBack,
}: {
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
} = {}) {
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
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
    });
  }, [isAnonymous, startNewChatWithMessage]);

  return (
    <ScreenChrome
      title="Goals"
      leading={leading}
      onBack={onBack}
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
          contentTop={HUB_NAV_GAP}
          contentBottom={hubListContentBottom({ withFab: false })}
          onCreateGoal={openCreateGoal}
        />
        <HubScrollTopFade height={BOTTOM_CHROME_FADE} />
      </View>
      <CreateGoalModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onPlanWithPearl={openGoalChat}
      />
    </ScreenChrome>
  );
}
