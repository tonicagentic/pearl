import { useMemo, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, NewspaperIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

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
import {
  dailyBriefNewAutomationHref,
  findDailyBriefAutomation,
} from "@/src/daily-brief-automation";
import { fetchIssues } from "@/src/issues-client";
import {
  firstNameFrom,
  overviewDateLabel,
  overviewGreeting,
} from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { issuesForSmartBucket } from "@/src/task-smart-lists";

const PREVIEW = 5;

/**
 * Home Today tab: greeting, due-today tasks, active agent threads,
 * and Daily Brief. Calendar/Email connect cards live in Settings for now.
 */
export function TodayHubBody() {
  const { viewerName } = useAuth();
  const { chats } = useChatList();
  const { selectChat } = useActiveChat();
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

  const automationsQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
  });
  const automationsReady = !automationsQuery.isLoading || Boolean(automationsQuery.data);
  const dailyBrief = findDailyBriefAutomation(automationsQuery.data);

  const issues = tasksQuery.data?.issues ?? [];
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

  const tasksLoading = tasksQuery.isLoading && !tasksQuery.data;
  const showTasks = tasksLoading || todayIssues.length > 0;
  const showAgent = activeChats.length > 0;

  return (
    <View className="gap-5">
      <View>
        <Text variant="title">{greeting}</Text>
        <Text variant="secondary" className="mt-1">
          {dateLabel}
        </Text>
      </View>

      {showTasks ? (
        <View className="gap-2">
          <SectionLabel>Tasks</SectionLabel>
          {tasksLoading ? (
            <ActivityIndicator color={mutedDot ?? undefined} />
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
      ) : null}

      {showAgent ? (
        <View className="gap-2">
          <SectionLabel>Agent</SectionLabel>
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
        </View>
      ) : null}

      {automationsReady ? (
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
              : "Set up a weekday news summary scheduled job"
          }
          accessibilityLabel={
            dailyBrief
              ? "Edit Daily Brief scheduled job"
              : "Set up Daily Brief scheduled job"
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
      ) : (
        <ActivityIndicator color={mutedDot ?? undefined} />
      )}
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
