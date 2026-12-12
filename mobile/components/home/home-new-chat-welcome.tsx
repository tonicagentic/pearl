import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  EyeOffIcon,
  LandmarkIcon,
  MailIcon,
  SparklesIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { Icon } from "@/components/ui/icon";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import {
  getEphemeralMode,
  subscribeEphemeralMode,
  toggleEphemeralMode,
} from "@/src/ephemeral-mode";
import { FINANCES_ENABLED, GMAIL_ENABLED } from "@/src/feature-flags";
import { fetchFinanceAccounts } from "@/src/finances-client";
import { fetchAllGoals } from "@/src/goals-client";
import { listMailboxes } from "@/src/mailboxes-client";
import { firstNameFrom, overviewGreeting } from "@/src/overview-ui";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

type SetupCardDef = {
  readonly id: "email" | "goal" | "bank";
  readonly title: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
};

export const SEE_WHAT_YOU_CAN_DO_PROMPT = "What can you do?";

export const JOB_EXAMPLE_PROMPTS: readonly string[] = [
  "Can you review this repo, and help me plan out a clean up based on usage logs.",
  "I want to add a feature to the mobile app.",
  "Can you test this app and find any awkward points",
  "Can you find instagram accounts and X profiles of young/college aged/Gen Z entrepreneur influencer types that I can DM to see if they’d be open to testing Pearl",
  "Can you let me know when the Backseat Lovers tickets are going to come on sale in San Francisco or Colorado.",
  "Can you let me know if I get a response from Vercel on my application to Vercel X",
];

/** Quick chat empty state: greeting, quick actions, and incomplete setup cards. */
export function NewChatWelcome({
  bottomInset = 0,
  onSendPrompt,
}: {
  /** Clearance so scrolled content clears the composer and bottom tab bar. */
  readonly bottomInset?: number;
  /** Send a prompt directly in the active quick chat thread. */
  readonly onSendPrompt?: (prompt: string) => void;
} = {}) {
  const { viewerName, signedIn, isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const [createGoalOpen, setCreateGoalOpen] = useState(false);

  const ephemeral = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );
  const clock = useMemo(() => new Date(), []);
  const greeting = overviewGreeting(clock, firstNameFrom(viewerName));

  const signedInAccount = Boolean(signedIn && !isAnonymous);

  const mailboxesQuery = useQuery({
    queryKey: queryKeys.mailboxes,
    queryFn: listMailboxes,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: signedInAccount && GMAIL_ENABLED,
  });

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: fetchAllGoals,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: signedInAccount,
  });

  const financesQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: signedInAccount && FINANCES_ENABLED,
  });

  const emailResolved = !signedInAccount || mailboxesQuery.data !== undefined;
  const emailConnected = Boolean(
    mailboxesQuery.data?.some((mailbox) => mailbox.status === "connected"),
  );
  const goalsResolved = !signedInAccount || goalsQuery.data !== undefined;
  const hasGoal = (goalsQuery.data?.length ?? 0) > 0;
  const financesResolved = !signedInAccount || financesQuery.data !== undefined;
  const bankConnected = (financesQuery.data?.feeds.length ?? 0) > 0;

  const openEmailSetup = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    router.push("/settings/email");
  }, [isAnonymous]);

  const openCreateGoal = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setCreateGoalOpen(true);
  }, [isAnonymous]);

  const planGoalWithPearl = useCallback(() => {
    if (!startNewChatWithMessage) return;
    startGoalChat({
      isAnonymous: Boolean(isAnonymous),
      startNewChatWithMessage,
      notifyChatSelectedFromDrawer:
        drawer?.notifyChatSelectedFromDrawer ?? (() => {}),
    });
  }, [
    drawer?.notifyChatSelectedFromDrawer,
    isAnonymous,
    startNewChatWithMessage,
  ]);

  const openBankSetup = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    router.push("/settings/money/bank-feeds");
  }, [isAnonymous]);

  const askWhatPearlCanDo = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (onSendPrompt) {
      onSendPrompt(SEE_WHAT_YOU_CAN_DO_PROMPT);
      return;
    }
    startNewChatWithMessage?.(SEE_WHAT_YOU_CAN_DO_PROMPT);
  }, [onSendPrompt, startNewChatWithMessage]);

  const incompleteSetupCards = useMemo((): readonly SetupCardDef[] => {
    const cards: SetupCardDef[] = [];
    if (GMAIL_ENABLED && emailResolved && !emailConnected) {
      cards.push({
        id: "email",
        title: "Connect your email",
        detail: "Check threads, draft replies, and watch for important updates",
        icon: MailIcon,
        onPress: openEmailSetup,
      });
    }
    if (goalsResolved && !hasGoal) {
      cards.push({
        id: "goal",
        title: "Create your first goal",
        detail: "Track an outcome with target dates, tasks, and check-ins",
        icon: TargetIcon,
        onPress: openCreateGoal,
      });
    }
    if (FINANCES_ENABLED && financesResolved && !bankConnected) {
      cards.push({
        id: "bank",
        title: "Connect your bank accounts",
        detail: "Track spending, recurring bills, and cash flow with Plaid",
        icon: LandmarkIcon,
        onPress: openBankSetup,
      });
    }
    return cards;
  }, [
    bankConnected,
    emailConnected,
    emailResolved,
    financesResolved,
    goalsResolved,
    hasGoal,
    openBankSetup,
    openCreateGoal,
    openEmailSetup,
  ]);

  const hasIncompleteSetup = incompleteSetupCards.length > 0;

  return (
    <>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{
          flexGrow: hasIncompleteSetup ? undefined : 1,
          justifyContent: hasIncompleteSetup ? undefined : "center",
          paddingTop: headerHeight + 16,
          paddingBottom: bottomInset + insets.bottom + 24,
          paddingHorizontal: 20,
          gap: 20,
        }}
      >
        <View className="items-center pt-2">
          <Text variant="title" weight="regular" className="text-center">
            {greeting}
          </Text>

          <View className="mt-3.5 flex-row flex-wrap items-center justify-center gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="See what you can do"
              onPress={askWhatPearlCanDo}
              className="flex-row items-center gap-1.5 rounded-full border border-border/60 bg-card px-3.5 py-1.5 active:opacity-70"
            >
              <Icon
                as={SparklesIcon}
                size={14}
                className="text-foreground"
              />
              <Text
                variant="caption"
                weight="medium"
                className="text-foreground"
              >
                See what you can do
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: ephemeral }}
              accessibilityLabel={
                ephemeral
                  ? "Temporary chat on — not saved to history or memory"
                  : "Enable temporary chat"
              }
              onPress={toggleEphemeralMode}
              className={cn(
                "flex-row items-center gap-1.5 rounded-full border px-3.5 py-1.5 active:opacity-70",
                ephemeral
                  ? "border-foreground bg-foreground"
                  : "border-border/60 bg-card",
              )}
            >
              <Icon
                as={EyeOffIcon}
                size={14}
                className={
                  ephemeral ? "text-background" : "text-muted-foreground"
                }
              />
              <Text
                variant="caption"
                weight="medium"
                className={
                  ephemeral ? "text-background" : "text-muted-foreground"
                }
              >
                {ephemeral ? "Temporary chat · Not saved" : "Temporary chat"}
              </Text>
            </Pressable>
          </View>
        </View>

        {hasIncompleteSetup ? (
          <View className="gap-2.5">
            <SectionLabel className="px-1">Get set up</SectionLabel>
            <View className="gap-2">
              {incompleteSetupCards.map((card) => (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  accessibilityLabel={card.title}
                  onPress={card.onPress}
                  className="flex-row items-center gap-3 rounded-2xl border border-border/60 bg-card px-3.5 py-3 active:opacity-75"
                >
                  <View className="size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Icon
                      as={card.icon}
                      size={17}
                      className="text-foreground"
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="label">{card.title}</Text>
                    <Text
                      variant="caption"
                      tone="muted"
                      numberOfLines={2}
                      className="leading-[17px]"
                    >
                      {card.detail}
                    </Text>
                  </View>
                  <Icon
                    as={ChevronRightIcon}
                    size={16}
                    className="shrink-0 text-muted-foreground"
                  />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <CreateGoalModal
        open={createGoalOpen}
        onClose={() => setCreateGoalOpen(false)}
        onPlanWithPearl={planGoalWithPearl}
      />
    </>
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
