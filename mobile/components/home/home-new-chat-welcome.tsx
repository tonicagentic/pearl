import { useCallback, useContext, useMemo } from "react";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import {
  SuggestionDeck,
  type SuggestionItem,
} from "@/components/home/suggestion-deck";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { ChatActionContext } from "@/src/chat/paid-action";
import { useActiveChat } from "@/src/chat-context";
import { setEphemeralMode } from "@/src/ephemeral-mode";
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

const JOB_EXAMPLE_CARDS: readonly {
  readonly id: string;
  readonly emoji: string;
  readonly title: string;
  readonly body: string;
  readonly cta: string;
  readonly prompt: string;
}[] = [
  {
    id: "keyboard",
    emoji: "⌨️",
    title: "Find a quiet mechanical keyboard",
    body: "Compare the top 5 options under $200 and save a comparison table to Library.",
    cta: "Compare options",
    prompt: JOB_EXAMPLE_PROMPTS[0]!,
  },
  {
    id: "weekly",
    emoji: "📅",
    title: "Plan a weekly focus review",
    body: "Every Monday at 8am, review active goals and send a short weekly focus plan.",
    cta: "Plan my week",
    prompt: JOB_EXAMPLE_PROMPTS[1]!,
  },
  {
    id: "inbox",
    emoji: "✉️",
    title: "Triage unread email",
    body: "Summarize recent unread emails, highlight anything needing a reply, and draft brief responses.",
    cta: "Summarize inbox",
    prompt: JOB_EXAMPLE_PROMPTS[2]!,
  },
  {
    id: "trip",
    emoji: "✈️",
    title: "Plan a 4-day weekend trip",
    body: "Compare flights and boutique hotels for next month and track price drops.",
    cta: "Compare trips",
    prompt: JOB_EXAMPLE_PROMPTS[3]!,
  },
  {
    id: "spend",
    emoji: "💸",
    title: "Review monthly spending",
    body: "Break down spending and flag recurring subscriptions you haven’t used recently.",
    cta: "Review spending",
    prompt: JOB_EXAMPLE_PROMPTS[4]!,
  },
];

type ChatStarter = {
  readonly id: string;
  readonly emoji: string;
  readonly title: string;
  readonly body: string;
  readonly cta: string;
  readonly kind: "job" | "prefill";
  readonly prefill?: string;
};

const CHAT_STARTERS: readonly ChatStarter[] = [
  {
    id: "job",
    emoji: "⚙️",
    title: "Start a background job",
    body: "Run multi-step research or recurring tasks. Pearl keeps going after you leave the chat.",
    cta: "Start a job",
    kind: "job",
  },
  {
    id: "research",
    emoji: "🔍",
    title: "Research a topic",
    body: "Compare options with sources and notes.",
    cta: "Research",
    kind: "prefill",
    prefill: "Research ",
  },
  {
    id: "draft",
    emoji: "✏️",
    title: "Draft or edit",
    body: "Write an email, plan, or summary.",
    cta: "Help me draft",
    kind: "prefill",
    prefill: "Help me draft ",
  },
];

/** Chat greeting and starters. */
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
  /** Prefill the active composer and focus the keyboard. */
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

  const handleStarter = useCallback(
    (action: ChatStarter) => {
      if (action.kind === "job") {
        if (onStartJob) {
          onStartJob();
          return;
        }
        if (isAnonymous) {
          router.push("/sign-in");
          return;
        }
        setEphemeralMode(false);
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

  const items = useMemo(
    (): readonly SuggestionItem[] =>
      CHAT_STARTERS.map((action) => ({
        id: action.id,
        emoji: action.emoji,
        title: action.title,
        body: action.body,
        cta: action.cta,
        onPress: () => handleStarter(action),
      })),
    [handleStarter],
  );

  const header = greetingReady ? (
    <Animated.View
      entering={motion ? FadeIn.duration(180) : undefined}
      className="items-center px-2 pb-1"
    >
      <Text variant="title" weight="regular" className="text-center">
        {greeting}
      </Text>
      <Text variant="label" tone="muted" weight="regular" className="mt-1 text-center">
        What can I help you with?
      </Text>
    </Animated.View>
  ) : null;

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

/** Prompt examples for New Job. */
export function JobExamplesWelcome({
  bottomInset = 0,
  onSendPrompt,
}: {
  /** Clearance so scrolled content clears the composer. */
  readonly bottomInset?: number;
  /** Send a prompt directly in the active job thread. */
  readonly onSendPrompt?: (prompt: string) => void;
} = {}) {
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const gate = useContext(ChatActionContext);
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const motion = useMotion();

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

  const items = useMemo(
    (): readonly SuggestionItem[] =>
      JOB_EXAMPLE_CARDS.map((card) => ({
        id: card.id,
        emoji: card.emoji,
        title: card.title,
        body: card.body,
        cta: card.cta,
        disabled: Boolean(gate?.block),
        onPress: () => startJobPrompt(card.prompt),
      })),
    [gate?.block, startJobPrompt],
  );

  return (
    <SuggestionDeck
      items={items}
      paddingTop={headerHeight + 16}
      bottomInset={bottomInset + insets.bottom + 24}
      header={
        <Animated.View
          entering={motion ? FadeIn.duration(180) : undefined}
          className="items-center px-2 pb-1"
        >
          <Text variant="title" weight="regular" className="text-center">
            New job
          </Text>
          <Text
            variant="label"
            tone="muted"
            weight="regular"
            className="mt-1 text-center"
          >
            {gate?.block
              ? "Example background jobs"
              : "Tap an example to start"}
          </Text>
        </Animated.View>
      }
    />
  );
}
