import { useMemo, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, NewspaperIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { PluginLogo } from "@/components/settings/plugin-logo";
import { TaskRow } from "@/components/tasks/task-row";
import { useTasksActions } from "@/components/tasks/use-tasks-actions";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import {
  chatListPresence,
  chatPresenceAccessibilityLabel,
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
} from "@/src/chat-presence";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { useAuth } from "@/src/auth";
import { fetchAutomations } from "@/src/automations-client";
import { getConnections } from "@/src/connections-client";
import {
  dailyBriefNewAutomationHref,
  findDailyBriefAutomation,
} from "@/src/daily-brief-automation";
import { fetchIssues } from "@/src/issues-client";
import {
  firstNameFrom,
  overviewDateLabel,
  overviewGreeting,
  overviewTasksLead,
} from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import {
  issuesForSmartBucket,
  smartListCounts,
} from "@/src/task-smart-lists";
import type { PluginMarkId } from "../../../lib/plugins/catalog";

const PREVIEW = 5;

const CONNECTIONS_QUERY_KEY = ["connections", "status"] as const;

/**
 * Home Today tab: greeting + today’s tasks, active agent threads,
 * and connection-aware calendar/email prompts.
 */
export function TodayHubBody() {
  const { viewerName } = useAuth();
  const { chats } = useChatList();
  const { selectChat, startNewChatWithMessage } = useActiveChat();
  const mutedDot = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const clock = useMemo(() => new Date(), []);
  const greeting = overviewGreeting(clock, firstNameFrom(viewerName));
  const dateLabel = overviewDateLabel(clock);

  const {
    busyId,
    patchIssue,
    setResolved,
    deleteTask,
  } = useTasksActions();

  const tasksQuery = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: fetchIssues,
  });

  const connectionsQuery = useQuery({
    queryKey: CONNECTIONS_QUERY_KEY,
    queryFn: getConnections,
  });

  const automationsQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
  });
  const dailyBrief = findDailyBriefAutomation(automationsQuery.data);

  const issues = tasksQuery.data?.issues ?? [];
  const counts = useMemo(() => smartListCounts(issues), [issues]);
  const todayIssues = useMemo(
    () => issuesForSmartBucket(issues, "today").slice(0, PREVIEW),
    [issues],
  );

  const activeChats = useMemo(
    () =>
      chats
        .filter((chat) => {
          const presence = chatListPresence(chat);
          return (
            presence === "working" ||
            presence === "waiting" ||
            presence === "unread"
          );
        })
        .slice(0, PREVIEW),
    [chats],
  );

  const calendarConnected =
    connectionsQuery.data?.find((row) => row.id === "calendar")?.status ===
    "connected";
  const gmailConnected =
    connectionsQuery.data?.find((row) => row.id === "gmail")?.status ===
    "connected";

  const lead = overviewTasksLead({
    dueToday: counts.today,
    inbox: counts.inbox,
  });

  return (
    <View className="gap-5">
      <View>
        <Text variant="title">{greeting}</Text>
        <Text variant="secondary" className="mt-1">
          {dateLabel}
        </Text>
        <Text variant="secondary" tone="muted" className="mt-2">
          {lead}
        </Text>
      </View>

      <View className="gap-2">
        <SectionLabel>Tasks</SectionLabel>
        {tasksQuery.isLoading && !tasksQuery.data ? (
          <ActivityIndicator color={mutedDot ?? undefined} />
        ) : todayIssues.length === 0 ? (
          <Text variant="body" tone="muted" className="px-1">
            Nothing due today.
          </Text>
        ) : (
          <View className="overflow-hidden rounded-2xl bg-muted/35">
            {todayIssues.map((issue, index) => (
              <TaskRow
                key={issue.id}
                issue={issue}
                index={index}
                busy={busyId === issue.id}
                onResolve={setResolved}
                onDelete={deleteTask}
                onUpdated={patchIssue}
              />
            ))}
          </View>
        )}
      </View>

      <View className="gap-2">
        <SectionLabel>Agent</SectionLabel>
        {activeChats.length === 0 ? (
          <Text variant="body" tone="muted" className="px-1">
            No active agent threads.
          </Text>
        ) : (
          <View className="overflow-hidden rounded-2xl bg-muted/35">
            {activeChats.map((chat, index) => {
              const presence = chatListPresence(chat);
              const markColor =
                presence === "waiting"
                  ? CHAT_PRESENCE_AMBER
                  : presence === "unread"
                    ? CHAT_PRESENCE_BLUE
                    : null;
              return (
                <Pressable
                  key={chat.id}
                  accessibilityRole="button"
                  accessibilityLabel={chatPresenceAccessibilityLabel(
                    chat.title,
                    presence,
                  )}
                  className={`min-h-12 flex-row items-center gap-2.5 px-3.5 py-3 active:bg-muted/50 ${
                    index > 0 ? "border-t border-border/40" : ""
                  }`}
                  onPress={() => {
                    void selectChat(chat.id);
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor:
                        markColor ?? mutedDot ?? "transparent",
                      opacity: markColor ? 1 : presence === "working" ? 0.7 : 0,
                    }}
                  />
                  <Text variant="body" className="min-w-0 flex-1" numberOfLines={1}>
                    {chat.title || "Untitled"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <View className="gap-2">
        <SectionLabel>Daily Brief</SectionLabel>
        <TodayActionCard
          logo={
            <View className="size-9 items-center justify-center rounded-[10px] bg-amber-500/15">
              <Icon as={NewspaperIcon} className="size-4 text-amber-700" />
            </View>
          }
          title="Daily Brief"
          subtitle={
            dailyBrief
              ? `${dailyBrief.scheduleSummary} · Edit`
              : "Set up a weekday news summary automation"
          }
          accessibilityLabel={
            dailyBrief
              ? "Edit Daily Brief automation"
              : "Set up Daily Brief automation"
          }
          onPress={() => {
            if (dailyBrief) {
              router.push(
                `/automations/edit?id=${encodeURIComponent(dailyBrief.id)}` as never,
              );
              return;
            }
            router.push(dailyBriefNewAutomationHref() as never);
          }}
        />
      </View>

      <View className="gap-2">
        <SectionLabel>Calendar</SectionLabel>
        <TodayActionCard
          logo={<PluginLogo id={"calendar" satisfies PluginMarkId} size={36} />}
          title="Google Calendar"
          subtitle={
            calendarConnected
              ? "Ask Pearl what’s on today"
              : "Connect to see today’s events"
          }
          accessibilityLabel={
            calendarConnected
              ? "Ask Pearl what’s on your calendar today"
              : "Connect Google Calendar"
          }
          onPress={() => {
            if (calendarConnected) {
              startNewChatWithMessage(
                "What’s on my calendar today? Summarize my events.",
              );
              return;
            }
            router.push("/settings/plugins/calendar" as never);
          }}
        />
      </View>

      <View className="gap-2">
        <SectionLabel>Email</SectionLabel>
        <TodayActionCard
          logo={<PluginLogo id={"gmail" satisfies PluginMarkId} size={36} />}
          title="Gmail"
          subtitle={
            gmailConnected
              ? "Ask Pearl for today’s inbox summary"
              : "Connect to see today’s email updates"
          }
          accessibilityLabel={
            gmailConnected
              ? "Ask Pearl for today’s inbox summary"
              : "Connect Gmail"
          }
          onPress={() => {
            if (gmailConnected) {
              startNewChatWithMessage(
                "Summarize important email updates in my inbox today.",
              );
              return;
            }
            router.push("/settings/plugins/gmail" as never);
          }}
        />
      </View>
    </View>
  );
}

function TodayActionCard({
  logo,
  title,
  subtitle,
  accessibilityLabel,
  onPress,
}: {
  readonly logo: ReactNode;
  readonly title: string;
  readonly subtitle: string;
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      className="flex-row items-center gap-3 overflow-hidden rounded-2xl bg-muted/35 px-3.5 py-3.5 active:bg-muted/50"
      onPress={onPress}
    >
      {logo}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="body" weight="medium" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="secondary" tone="muted" numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      <Icon as={ChevronRightIcon} className="size-4 text-muted-foreground" />
    </Pressable>
  );
}
