import { useCallback, useContext, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  JobsIcon,
  ArrowUpRightIcon,
  PenLineIcon,
  SearchIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { ChatActionContext } from "@/src/chat/paid-action";
import { useActiveChat } from "@/src/chat-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { firstNameFrom, overviewGreeting } from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

export const JOB_EXAMPLE_PROMPTS: readonly string[] = [
  "Research the top 5 options for a quiet mechanical keyboard under $200 and save a comparison table to Library.",
  "Every Monday at 8am, review my active goals and send me a short weekly focus plan.",
  "Summarize my recent unread emails, highlight anything needing a reply, and draft brief responses.",
  "Compare flights and boutique hotels for a 4-day weekend trip next month and track price drops.",
  "Review my monthly spending breakdown and flag any recurring subscriptions I haven’t used recently.",
];

type StarterAction = {
  readonly id: string;
  readonly label: string;
  readonly subtitle: string;
  readonly icon: LucideIcon;
  readonly kind: "job" | "prefill";
  readonly prefill?: string;
};

export const HOME_STARTER_ACTIONS: readonly StarterAction[] = [
  {
    id: "job",
    label: "Start a background job",
    subtitle: "Run multi-step research or recurring tasks",
    icon: JobsIcon,
    kind: "job",
  },
  {
    id: "research",
    label: "Research a topic",
    subtitle: "Compare options with sources & notes",
    icon: SearchIcon,
    kind: "prefill",
    prefill: "Research ",
  },
  {
    id: "draft",
    label: "Draft or edit",
    subtitle: "Write an email, plan, or summary",
    icon: PenLineIcon,
    kind: "prefill",
    prefill: "Help me draft ",
  },
];

/** Quick chat empty state: serene greeting + thumb-reachable quick starters. */
export function NewChatWelcome({
  bottomInset = 0,
  composerHasText = false,
  onPrefillPrompt,
  onStartJob,
}: {
  /** Clearance so scrolled content clears the composer and bottom tab bar. */
  readonly bottomInset?: number;
  /** Hide quick starter rows once the user starts typing. */
  readonly composerHasText?: boolean;
  /** Prefill the active quick-chat composer and focus the keyboard. */
  readonly onPrefillPrompt?: (text: string) => void;
  /** Start a durable background job thread. */
  readonly onStartJob?: () => void;
} = {}) {
  const { isAnonymous, viewerName, viewerProfileReady = true } = useAuth();
  const { newChat } = useActiveChat();
  const motion = useMotion();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();

  const clock = useMemo(() => new Date(), []);
  const firstName = firstNameFrom(viewerName);
  const greetingReady = viewerProfileReady || Boolean(firstName);
  const greeting = overviewGreeting(clock, firstName);

  const handleStarterPress = useCallback(
    (action: StarterAction) => {
      if (action.kind === "job") {
        if (onStartJob) {
          onStartJob();
          return;
        }
        if (isAnonymous) {
          router.push("/sign-in");
          return;
        }
        newChat();
        router.push({ pathname: "/chat", params: { mode: "job" } });
        return;
      }
      if (action.prefill && onPrefillPrompt) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPrefillPrompt(action.prefill);
        requestAnimationFrame(() => focusComposerInput());
      }
    },
    [isAnonymous, newChat, onPrefillPrompt, onStartJob],
  );

  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "space-between",
        paddingTop: headerHeight + 16,
        paddingBottom: bottomInset + insets.bottom + 16,
        paddingHorizontal: 20,
      }}
    >
      <View className="flex-1 items-center justify-center py-6">
        {greetingReady ? (
          <Animated.View
            entering={motion ? FadeIn.duration(180) : undefined}
            className="items-center"
          >
            <Text variant="title" weight="regular" className="text-center">
              {greeting}
            </Text>
          </Animated.View>
        ) : null}
      </View>

      {!composerHasText ? (
        <Animated.View
          entering={motion ? FadeIn.duration(180) : undefined}
          className="mb-2 overflow-hidden rounded-[20px] border-border bg-card"
          style={{ borderWidth: StyleSheet.hairlineWidth }}
        >
          {HOME_STARTER_ACTIONS.map((action, index) => (
            <View key={action.id}>
              {index > 0 ? (
                <View
                  className="ml-[58px] bg-border"
                  style={{ height: StyleSheet.hairlineWidth }}
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityHint={action.subtitle}
                onPress={() => handleStarterPress(action)}
                className="flex-row items-center gap-3 px-3.5 py-2.5 active:bg-muted/50"
              >
                <View className="size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                  <Icon
                    as={action.icon}
                    size={17}
                    className="text-foreground"
                  />
                </View>
                <View className="min-w-0 flex-1">
                  <Text variant="detail" weight="medium">
                    {action.label}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {action.subtitle}
                  </Text>
                </View>
                <Icon
                  as={ArrowUpRightIcon}
                  size={15}
                  className="shrink-0 text-muted-foreground/70"
                />
              </Pressable>
            </View>
          ))}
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
  const gate = useContext(ChatActionContext);
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();

  const startJobPrompt = useCallback(
    (prompt: string) => {
      if (gate?.getBlock()) return;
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
    [gate, isAnonymous, onSendPrompt, queryClient, startNewChatWithMessage],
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
                as={JobsIcon}
                size={16}
                className="text-foreground"
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text variant="label">Jobs (persistent threads)</Text>
              <Text variant="caption" tone="muted">
                {gate?.block ? "Example background jobs" : "Tap any example to start a background job with Pearl"}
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
                disabled={Boolean(gate?.block)}
                onPress={() => startJobPrompt(prompt)}
                className="flex-row items-start gap-2.5 px-4 py-3 active:bg-muted/50"
              >
                <Text
                  variant="detail"
                  className="min-w-0 flex-1"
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
