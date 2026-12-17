import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

import { useChatSearch } from "@/components/history/use-chat-search";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { JobsList } from "@/components/jobs/jobs-list";
import type {
  JobsListActionHandlers,
  JobsListSection,
} from "@/components/jobs/jobs-list-types";
import { SettingsEditSheet } from "@/components/settings/settings-edit-sheet";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ProjectsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { SearchField, TextField } from "@/components/ui/text-field";
import { isJobListItem } from "@/src/chat/chat-presentation";
import { useAuth } from "@/src/auth";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { listChats, type ChatListItem } from "@/src/chats-client";
import { setEphemeralMode } from "@/src/ephemeral-mode";
import { groupSessionsForProjects } from "@/src/group-sessions";
import { useNetworkStatus } from "@/src/network-status";
import { reconcileHistory, savedHistory, subscribeHistory } from "@/src/offline/history";
import { hasStore } from "@/src/offline/store";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

const POLL_ACTIVE_MS = 4_000;
const FOCUS_REFETCH_MIN_MS = 2_000;
const SEARCH_DEBOUNCE_MS = 180;

type SessionsPage = {
  chats: ChatListItem[];
  nextCursor: string | null;
};
type SessionsInfiniteData = InfiniteData<SessionsPage, string | null>;

export function ProjectsSessionsHub({
  contentBottom = 24,
  onStartNewJob,
}: {
  readonly contentBottom?: number;
  readonly onStartNewJob?: () => void;
}) {
  const { isAnonymous, signedIn } = useAuth();
  const { offline } = useNetworkStatus();
  const { selectChat, newChat } = useActiveChat();
  const { chats: liveChats, deleteChat, renameChat, setChatProject } =
    useChatList();
  const queryClient = useQueryClient();

  const [projects, setProjects] = useState<
    readonly { readonly id: string; readonly name: string }[] | null
  >(
    () =>
      queryClient.getQueryData<Awaited<ReturnType<typeof fetchProjects>>>(
        queryKeys.projects,
      ) ?? null,
  );
  const [saved, setSaved] = useState<ChatListItem[]>([]);
  useEffect(() => {
    if (!offline || !signedIn || isAnonymous) return;
    const refresh = () => setSaved(savedHistory().filter(isJobListItem));
    refresh();
    return subscribeHistory(refresh);
  }, [offline, signedIn, isAnonymous]);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ChatListItem | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [projectTargetId, setProjectTargetId] = useState<string | null>(null);
  const [emptyRefreshing, setEmptyRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [archivedIds, setArchivedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const lastFocusRefetchRef = useRef(0);

  const trimmedQuery = searchQuery.trim();
  const searchActive = trimmedQuery.length > 0;
  const {
    hits: remoteSearchHits,
    loading: searchLoading,
    failed: searchFailed,
  } = useChatSearch(
    signedIn && !isAnonymous ? trimmedQuery : "",
    SEARCH_DEBOUNCE_MS,
  );

  const projectNames = useMemo(
    () => new Map([...(projects ?? [])].map((project) => [project.id, project.name])),
    [projects],
  );

  const sessionsQuery = useInfiniteQuery({
    queryKey: queryKeys.jobs,
    queryFn: async ({ pageParam }) => {
      const page = await listChats(pageParam ?? null, { mode: "durable" });
      return { ...page, chats: reconcileHistory(page.chats) };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: signedIn && !isAnonymous && !offline,
    refetchInterval: (query) => {
      const items = query.state.data?.pages.flatMap((page) => page.chats) ?? [];
      const anyActive = items.some(
        (item) => item.presence === "working" || item.presence === "waiting",
      );
      return anyActive ? POLL_ACTIVE_MS : false;
    },
  });

  useFocusEffect(
    useCallback(() => {
      if (!signedIn || isAnonymous || offline) return;
      let cancelled = false;
      void queryClient
        .ensureQueryData({
          queryKey: queryKeys.projects,
          queryFn: fetchProjects,
          staleTime: DOMAIN_LIST_STALE_MS,
        })
        .then((rows) => {
          if (!cancelled) setProjects(rows);
        })
        .catch(() => {
          if (!cancelled) setProjects((current) => current ?? []);
        });

      const now = Date.now();
      if (now - lastFocusRefetchRef.current >= FOCUS_REFETCH_MIN_MS) {
        lastFocusRefetchRef.current = now;
        void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
      }
      return () => {
        cancelled = true;
      };
    }, [isAnonymous, offline, queryClient, signedIn]),
  );

  const liveById = useMemo(
    () => new Map(liveChats.map((chat) => [chat.id, chat])),
    [liveChats],
  );

  const sessions = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatListItem[] = [];
    const pages = sessionsQuery.data?.pages ?? [];
    for (const page of offline ? [...pages, { chats: saved }] : pages) {
      for (const item of page.chats) {
        const live = liveById.get(item.id);
        if (!isJobListItem(live ?? item)) continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(
          live
            ? {
                ...item,
                presence: live.presence ?? item.presence,
                waitingForInput: live.waitingForInput ?? item.waitingForInput,
                projectId: live.projectId ?? item.projectId,
                title: live.title || item.title,
              }
            : item,
        );
      }
    }
    return reconcileHistory(out);
  }, [sessionsQuery.data, liveById, offline, saved]);

  const displayedSessions = useMemo(() => {
    if (!searchActive) return sessions;
    const needle = trimmedQuery.toLowerCase();
    const localMatches = sessions.filter((session) => {
      if (session.title.toLowerCase().includes(needle)) return true;
      if (session.lastMessagePreview?.toLowerCase().includes(needle)) return true;
      const projectName = session.projectId
        ? projectNames.get(session.projectId)
        : undefined;
      if (projectName?.toLowerCase().includes(needle)) return true;
      return false;
    });

    if (!remoteSearchHits || remoteSearchHits.length === 0) {
      return localMatches;
    }

    const sessionsById = new Map(sessions.map((session) => [session.id, session]));
    const seen = new Set(localMatches.map((session) => session.id));
    const merged = [...localMatches];
    for (const hit of remoteSearchHits) {
      if (
        !isJobListItem(sessionsById.get(hit.id) ?? hit) ||
        seen.has(hit.id) ||
        archivedIds.has(hit.id)
      ) {
        continue;
      }
      seen.add(hit.id);
      merged.push(sessionsById.get(hit.id) ?? hit);
    }
    return reconcileHistory(merged);
  }, [
    archivedIds,
    projectNames,
    remoteSearchHits,
    searchActive,
    sessions,
    trimmedQuery,
  ]);

  const sections = useMemo((): readonly JobsListSection[] => {
    const grouped = groupSessionsForProjects({
      sessions: displayedSessions,
      projectNames,
    });
    const out: JobsListSection[] = [];
    if (grouped.loose.length > 0) {
      out.push({ id: "sessions", title: "Sessions", jobs: grouped.loose });
    }
    for (const folder of grouped.folders) {
      out.push({
        id: folder.id,
        title: folder.name,
        icon: "folder",
        jobs: folder.sessions,
      });
    }
    return out;
  }, [displayedSessions, projectNames]);

  const { refetch: refetchSessions } = sessionsQuery;
  const handleRefresh = useCallback(async () => {
    if (offline || !signedIn || isAnonymous) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await Promise.allSettled([
      refetchSessions({ cancelRefetch: false }),
      queryClient
        .fetchQuery({ queryKey: queryKeys.projects, queryFn: fetchProjects })
        .then((rows) => setProjects(rows)),
    ]);
  }, [isAnonymous, refetchSessions, offline, queryClient, signedIn]);

  const handleEmptyRefresh = useCallback(() => {
    setEmptyRefreshing(true);
    void handleRefresh().finally(() => {
      setEmptyRefreshing(false);
    });
  }, [handleRefresh]);

  const handleOpenSession = useCallback(
    (item: ChatListItem) => {
      void Haptics.selectionAsync().catch(() => {});
      void selectChat(item.id, { switchToChatTab: false }).then((selected) => {
        if (!selected) return;
        router.push({
          pathname: "/chat",
          params: { mode: "job" },
        });
      });
    },
    [selectChat],
  );

  const handleNewSession = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (onStartNewJob) {
      onStartNewJob();
      return;
    }
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setEphemeralMode(false);
    newChat();
    router.push({
      pathname: "/chat",
      params: { mode: "job" },
    });
  }, [isAnonymous, newChat, onStartNewJob]);

  const updateSessionInCache = useCallback(
    (
      sessionId: string,
      updater: (chat: ChatListItem) => ChatListItem | null,
    ): SessionsInfiniteData | undefined => {
      const previous = queryClient.getQueryData<SessionsInfiniteData>(
        queryKeys.jobs,
      );
      if (hasStore()) return previous;
      queryClient.setQueryData<SessionsInfiniteData>(queryKeys.jobs, (current) => {
        if (!current) return current;
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            chats: page.chats.flatMap((chat) => {
              if (chat.id !== sessionId) return [chat];
              const next = updater(chat);
              return next ? [next] : [];
            }),
          })),
        };
      });
      return previous;
    },
    [queryClient],
  );

  const handleArchive = useCallback(
    (session: ChatListItem) => {
      Alert.alert(
        "Archive session?",
        "This removes the session and cannot be undone.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Archive",
            style: "destructive",
            onPress: () => {
              const previous = updateSessionInCache(session.id, () => null);
              setArchivedIds((ids) => new Set(ids).add(session.id));
              void deleteChat(session.id)
                .then(() => {
                  void Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Success,
                  ).catch(() => {});
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.jobs,
                  });
                })
                .catch(() => {
                  setArchivedIds((ids) => {
                    const next = new Set(ids);
                    next.delete(session.id);
                    return next;
                  });
                  if (previous) {
                    queryClient.setQueryData(queryKeys.jobs, previous);
                  }
                  Alert.alert(
                    "Could not archive session",
                    "Check your connection and try again.",
                  );
                });
            },
          },
        ],
      );
    },
    [deleteChat, queryClient, updateSessionInCache],
  );

  const handleMoveToProject = useCallback((session: ChatListItem) => {
    void Haptics.selectionAsync().catch(() => {});
    setProjectTargetId(session.id);
    setProjectPickerOpen(true);
  }, []);

  const applyProjectLink = useCallback(
    (
      sessionId: string,
      project: { readonly id: string; readonly name: string } | null,
    ) => {
      const projectId = project?.id ?? null;
      if (project) {
        setProjects((current) => {
          const list = current ?? [];
          if (list.some((item) => item.id === project.id)) return list;
          return [{ id: project.id, name: project.name }, ...list];
        });
      }
      const previous = updateSessionInCache(sessionId, (chat) => ({
        ...chat,
        projectId,
      }));
      void setChatProject(sessionId, projectId)
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
          void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        })
        .catch(() => {
          if (previous) {
            queryClient.setQueryData(queryKeys.jobs, previous);
          }
          Alert.alert(
            "Could not update project",
            "Check your connection and try again.",
          );
        });
    },
    [queryClient, setChatProject, updateSessionInCache],
  );

  const handleRemoveFromProject = useCallback(
    (session: ChatListItem) => {
      void Haptics.selectionAsync().catch(() => {});
      applyProjectLink(session.id, null);
    },
    [applyProjectLink],
  );

  const saveName = useCallback(
    (session: ChatListItem, value?: string) => {
      const next = value?.trim();
      if (!next || next === session.title) return;
      const previous = updateSessionInCache(session.id, (chat) => ({
        ...chat,
        title: next,
      }));
      void renameChat(session.id, next)
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
        })
        .catch(() => {
          if (previous) queryClient.setQueryData(queryKeys.jobs, previous);
          Alert.alert("Could not rename session", "Please try again.");
        });
    },
    [queryClient, renameChat, updateSessionInCache],
  );

  const handleRename = useCallback(
    (session: ChatListItem) => {
      if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
        Alert.prompt(
          "Rename session",
          undefined,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Save",
              onPress: (value?: string) => saveName(session, value),
            },
          ],
          "plain-text",
          session.title,
        );
        return;
      }
      setRenameTitle(session.title);
      setRenameTarget(session);
    },
    [saveName],
  );

  const actions = useMemo<JobsListActionHandlers>(
    () => ({
      onArchive: handleArchive,
      onMoveToProject: handleMoveToProject,
      onRemoveFromProject: handleRemoveFromProject,
      onRename: handleRename,
    }),
    [handleArchive, handleMoveToProject, handleRemoveFromProject, handleRename],
  );

  const showSearchBar = sessions.length > 0 || searchActive;

  return (
    <View style={{ flex: 1 }}>
      {showSearchBar ? (
        <SearchField
          accessibilityLabel="Search sessions"
          placeholder="Search sessions"
          returnKeyType="search"
          value={searchQuery}
          onChangeText={setSearchQuery}
          containerStyle={{
            marginHorizontal: 16,
            marginBottom: 8,
          }}
        />
      ) : null}

      {sessions.length > 0 && offline ? <OfflineBanner compact /> : null}
      {sessionsQuery.isError && !offline && sessions.length > 0 ? (
        <RetryBanner
          message="Couldn’t refresh sessions."
          onPress={handleRefresh}
        />
      ) : null}
      {searchFailed && displayedSessions.length > 0 ? (
        <Text variant="caption" tone="muted" className="px-5 pb-2">
          Search unavailable. Showing saved matches.
        </Text>
      ) : null}
      {!signedIn || isAnonymous ? (
        <Text variant="secondary" tone="muted" className="p-5 text-center">
          Sign in to view sessions.
        </Text>
      ) : offline && sessions.length === 0 ? (
        <ErrorState variant="offline" message="Reconnect to check for sessions." />
      ) : sessionsQuery.isError && sessions.length === 0 ? (
        <ErrorState message="Couldn’t load sessions." onRetry={handleRefresh} />
      ) : sessionsQuery.isPending && sessions.length === 0 ? (
        <View className="flex-1 items-center justify-center px-6">
          <ActivityIndicator />
        </View>
      ) : sessions.length === 0 && !searchActive ? (
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: contentBottom,
          }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={emptyRefreshing}
              onRefresh={handleEmptyRefresh}
            />
          }
        >
          <HubEmptyState
            graphic={<ProjectsIllustration />}
            title="No sessions yet"
            description="Sessions show up here. A project folder appears when one is linked to a workspace."
            action={{ label: "New session", onPress: handleNewSession }}
          />
        </ScrollView>
      ) : displayedSessions.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8 pb-24">
          {searchLoading ? (
            <ActivityIndicator />
          ) : (
            <Text variant="secondary" tone="muted" className="text-center">
              {searchFailed
                ? "Search unavailable. No matches in saved sessions."
                : offline
                  ? "No matches in saved sessions."
                  : "No matching sessions"}
            </Text>
          )}
        </View>
      ) : (
        <JobsList
          jobs={displayedSessions}
          sections={sections}
          showProjectChip={false}
          projectNames={projectNames}
          contentBottom={contentBottom}
          hasNextPage={!offline && !searchActive && Boolean(sessionsQuery.hasNextPage)}
          isFetchingNextPage={!searchActive && sessionsQuery.isFetchingNextPage}
          onLoadMore={() => {
            if (
              !searchActive &&
              sessionsQuery.hasNextPage &&
              !sessionsQuery.isFetchingNextPage
            ) {
              void sessionsQuery.fetchNextPage();
            }
          }}
          onRefresh={handleRefresh}
          onOpenJob={handleOpenSession}
          actions={actions}
        />
      )}

      {renameTarget ? (
        <SettingsEditSheet
          open
          title="Rename session"
          onClose={() => setRenameTarget(null)}
        >
          <TextField
            autoFocus
            accessibilityLabel="Session title"
            value={renameTitle}
            onChangeText={setRenameTitle}
          />
          <Button
            label="Save"
            disabled={!renameTitle.trim()}
            onPress={() => {
              saveName(renameTarget, renameTitle);
              setRenameTarget(null);
            }}
          />
        </SettingsEditSheet>
      ) : null}
      <ProjectPickerModal
        open={projectPickerOpen}
        description="Pick a project to use as this session’s workspace folder."
        onClose={() => {
          setProjectPickerOpen(false);
          setProjectTargetId(null);
        }}
        onSelect={(project) => {
          const sessionId = projectTargetId;
          setProjectPickerOpen(false);
          setProjectTargetId(null);
          if (!sessionId) return;
          applyProjectLink(sessionId, project);
        }}
      />
    </View>
  );
}
