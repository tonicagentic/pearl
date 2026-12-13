import { useCallback, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { ArrowUpRightIcon } from "lucide-react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { Icon } from "@/components/ui/icon";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { firstNameFrom, overviewGreeting } from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

export const JOB_EXAMPLE_PROMPTS: readonly string[] = [
  "Can you review this repo, and help me plan out a clean up based on usage logs.",
  "I want to add a feature to the mobile app.",
  "Can you test this app and find any awkward points",
  "Can you find instagram accounts and X profiles of young/college aged/Gen Z entrepreneur influencer types that I can DM to see if they’d be open to testing Pearl",
  "Can you let me know when the Backseat Lovers tickets are going to come on sale in San Francisco or Colorado.",
  "Can you let me know if I get a response from Vercel on my application to Vercel X",
];

/** Quick chat empty state: only the time-of-day greeting. */
export function NewChatWelcome({
  bottomInset = 0,
}: {
  /** Clearance so scrolled content clears the composer and bottom tab bar. */
  readonly bottomInset?: number;
} = {}) {
  const { viewerName, viewerProfileReady = true } = useAuth();
  const motion = useMotion();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();

  const clock = useMemo(() => new Date(), []);
  const firstName = firstNameFrom(viewerName);
  const greetingReady = viewerProfileReady || Boolean(firstName);
  const greeting = overviewGreeting(clock, firstName);

  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingTop: headerHeight + 16,
        paddingBottom: bottomInset + insets.bottom + 24,
        paddingHorizontal: 20,
      }}
    >
      {greetingReady ? (
        <Animated.View
          entering={motion ? FadeIn.duration(240) : undefined}
          className="items-center"
        >
          <Text variant="title" weight="regular" className="text-center">
            {greeting}
          </Text>
        </Animated.View>
      ) : null}
    </ScrollView>
  );
}

/** Durable job chat empty state: only persistent Job prompt examples. */
export function JobExamplesWelcome({
  bottomInset = 0,
  onSendPrompt,
}: {
  /** Clearance so scrolled content clears the composer. */
  readonly bottomInset?: number;
  /** Send a prompt directly in the active durable job thread. */
  readonly onSendPrompt?: (prompt: string) => void;
} = {}) {
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();

  const startJobPrompt = useCallback(
    (prompt: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      if (isAnonymous) {
        router.push("/sign-in");
        return;
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
      if (onSendPrompt) {
        onSendPrompt(prompt);
        return;
      }
      startNewChatWithMessage?.(prompt);
    },
    [isAnonymous, onSendPrompt, queryClient, startNewChatWithMessage],
  );

  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={{
        paddingTop: headerHeight + 16,
        paddingBottom: bottomInset + insets.bottom + 24,
        paddingHorizontal: 20,
      }}
    >
      <View className="gap-2.5">
        <SectionLabel className="px-1">Examples</SectionLabel>
        <View className="overflow-hidden rounded-2xl border border-border/60 bg-card">
          <View className="flex-row items-center gap-2.5 px-4 pt-3.5 pb-3">
            <View className="size-8 shrink-0 items-center justify-center rounded-full bg-muted">
              <Icon
                as={JobsLoopIcon}
                size={16}
                className="text-foreground"
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text variant="label">Jobs (persistent threads)</Text>
              <Text variant="caption" tone="muted">
                Tap any example to start a background job with Pearl
              </Text>
            </View>
          </View>

          {JOB_EXAMPLE_PROMPTS.map((prompt) => (
            <View key={prompt}>
              <View
                className="mx-4 bg-border/60"
                style={{ height: StyleSheet.hairlineWidth }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Start job: ${prompt}`}
                onPress={() => startJobPrompt(prompt)}
                className="flex-row items-start gap-2.5 px-4 py-3 active:bg-muted/50"
              >
                <Text
                  variant="secondary"
                  className="min-w-0 flex-1 leading-[20px] text-foreground"
                >
                  {prompt}
                </Text>
                <Icon
                  as={ArrowUpRightIcon}
                  size={15}
                  className="mt-0.5 shrink-0 text-muted-foreground"
                />
              </Pressable>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
