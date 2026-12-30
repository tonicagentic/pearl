import { useCallback, useContext, useMemo } from "react";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn } from "react-native-reanimated";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  BOOT_GREETING_RISE_PX,
  bootFadeEnter,
  useMotion,
} from "@/components/assistant-ui/elements/surfaces";
import { ThreadComponentsContext } from "@/components/assistant-ui/elements/thread-components-context";
import { PearlCharacter } from "@/components/pearl-character/pearl-character";
import {
  BOOT_GREETING_DELAY_MS,
  useBootEntrance,
} from "@/components/shell/boot-entrance";
import {
  SuggestionDeck,
  type SuggestionItem,
} from "@/components/home/suggestion-deck";
import { Text } from "@/components/ui/text";
import { EMPTY_STATE_PROMPTS } from "@/lib/chat/empty-state-prompts";
import { rankOnboardingPrompts } from "@/lib/onboarding/catalog";
import { useAuth } from "@/src/auth";
import { focusComposerInput } from "@/src/composer-input-focus";
import { useOnboarding } from "@/src/onboarding";
import { activateOnboardingPrompt } from "@/src/onboarding-activation";
import { firstNameFrom, overviewGreeting } from "@/src/overview-ui";
import { captureMobileEvent } from "@/src/posthog";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/** Chat greeting and starters. */
export function NewChatWelcome({
  bottomInset = 0,
  composerHasText = false,
  onPrefillPrompt,
}: {
  /** Clearance so scrolled content clears the composer and bottom tab bar. */
  readonly bottomInset?: number;
  /** Hide quick starter rows once the user starts typing. */
  readonly composerHasText?: boolean;
  /** Prefill the active composer and focus the keyboard. */
  readonly onPrefillPrompt?: (text: string) => void;
} = {}) {
  const { viewerName, viewerProfileReady = true } = useAuth();
  const { showPearl } = useContext(ThreadComponentsContext);
  const { state: onboarding } = useOnboarding();
  const motion = useMotion();
  const boot = useBootEntrance();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();

  const clock = useMemo(() => new Date(), []);
  const firstName = firstNameFrom(viewerName);
  const greetingReady = viewerProfileReady || Boolean(firstName);
  const greeting = overviewGreeting(clock, firstName);

  const handleStarter = useCallback(
    (id: string, prompt: string) => {
      if (onPrefillPrompt) {
        activateOnboardingPrompt({
          id,
          prompt,
          version: onboarding.version,
          prefill: onPrefillPrompt,
          focus: () => requestAnimationFrame(() => focusComposerInput()),
          capture: captureMobileEvent,
          haptic: () => {
            void Haptics.impactAsync(
              Haptics.ImpactFeedbackStyle.Light,
            ).catch(() => {});
          },
        });
      }
    },
    [onPrefillPrompt, onboarding.version],
  );

  const items = useMemo(
    (): readonly SuggestionItem[] =>
      rankOnboardingPrompts(
        EMPTY_STATE_PROMPTS,
        onboarding.focusIds,
      ).map((action) => ({
        id: action.id,
        emoji: action.emoji,
        title: action.title,
        body: action.body,
        cta: action.cta,
        onPress: () => handleStarter(action.id, action.prompt),
      })),
    [handleStarter, onboarding.focusIds],
  );

  const header = (
    <View className="items-center px-2 pb-1">
      {showPearl && (
        <View className="mb-3">
          <PearlCharacter size={64} interactive />
        </View>
      )}
      {greetingReady ? (
        <Animated.View
          entering={
            !motion
              ? undefined
              : boot
                ? bootFadeEnter(BOOT_GREETING_DELAY_MS, BOOT_GREETING_RISE_PX)
                : FadeIn.duration(180)
          }
        >
          <Text variant="title" weight="regular" className="text-center">
            {greeting}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );

  return (
    <SuggestionDeck
      items={items}
      hidden={composerHasText}
      paddingTop={headerHeight + 16}
      bottomInset={bottomInset + insets.bottom + 16}
      header={header}
    />
  );
}
