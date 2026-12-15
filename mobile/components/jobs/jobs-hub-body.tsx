import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { ClockIcon } from "@/components/ui/icons";
import { useChatSearch } from "@/components/history/use-chat-search";

import { AutomationsHubBody } from "@/components/automations/automations-hub-body";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { JobsList } from "@/components/jobs/jobs-list";
import { isJobListItem } from "@/src/chat/chat-presentation";
import { setEphemeralMode } from "@/src/ephemeral-mode";
import { SettingsEditSheet } from "@/components/settings/settings-edit-sheet";
import { Button } from "@/components/ui/button";
import type { JobsListActionHandlers } from "@/components/jobs/jobs-list-types";
import { JobsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { useNetworkStatus } from "@/src/network-status";
import { Text } from "@/components/ui/text";
import { SearchField, TextField } from "@/components/ui/text-field";
import { useAuth } from "@/src/auth";
import { schedules } from "@/src/offline/settings";
import { reconcileHistory, savedHistory, subscribeHistory } from "@/src/offline/history";
import { hasStore } from "@/src/offline/store";
import { useActiveChat, useChatList } from "@/src/chat-context";
import {
  listChats,
  type ChatListItem,
} from "@/src/chats-client";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

export { formatJobTimestamp } from "@/components/jobs/jobs-list-types";

const POLL_ACTIVE_MS = 4_000;
const FOCUS_REFETCH_MIN_MS = 2_000;
const SEARCH_DEBOUNCE_MS = 180;

type JobsPage = {
  chats: ChatListItem[];
  nextCursor: string | null;
};
type JobsInfiniteData = InfiniteData<JobsPage, string | null>;

export function JobsHubBody({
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
  >(() => queryClient.getQueryData<Awaited<ReturnType<typeof fetchProjects>>>(queryKeys.projects) ?? null);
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
  const [segment, setSegment] = useState<"active" | "scheduled">("active");

  const automationsCountQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: schedules.read,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: signedIn && !isAnonymous,
  });
  const scheduledCount = (automationsCountQuery.data ?? []).filter(
    (item) => item.enabled,
  ).length;

  const [searchQuery, setSearchQuery] = useState("");
  const [archivedIds, setArchivedIds] = useState<ReadonlySet<string>>(() => new Set());
  const lastFocusRefetchRef = useRef(0);

  const trimmedQuery = searchQuery.trim();
  const searchActive = trimmedQuery.length > 0;
  const { hits: remoteSearchHits, loading: searchLoading, failed: searchFailed } = useChatSearch(
    signedIn && !isAnonymous && segment === "active" ? trimmedQuery : "",
    SEARCH_DEBOUNCE_MS,
  );

  const projectNames = useMemo(
    () =>
      new Map(
        [...(projects ?? [])].map((project) => [project.id, project.name]),
      ),
    [projects],
  );

  const jobsQuery = useInfiniteQuery({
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

  // Merge live chat-context presence (e.g. instant read/working transitions)
  // onto the paginated Jobs filter.
  const liveById = useMemo(
    () => new Map(liveChats.map((chat) => [chat.id, chat])),
    [liveChats],
  );

  const jobs = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatListItem[] = [];
    const pages = jobsQuery.data?.pages ?? [];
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
  }, [jobsQuery.data, liveById, offline, saved]);

  const displayedJobs = useMemo(() => {
    if (!searchActive) return jobs;
    const needle = trimmedQuery.toLowerCase();
    const localMatches = jobs.filter((job) => {
      if (job.title.toLowerCase().includes(needle)) return true;
      if (job.lastMessagePreview?.toLowerCase().includes(needle)) return true;
      const projectName = job.projectId
        ? projectNames.get(job.projectId)
        : undefined;
      if (projectName?.toLowerCase().includes(needle)) return true;
      return false;
    });

    if (!remoteSearchHits || remoteSearchHits.length === 0) {
      return localMatches;
    }

    const jobsById = new Map(jobs.map((job) => [job.id, job]));
    const seen = new Set(localMatches.map((job) => job.id));
    const merged = [...localMatches];
    for (const hit of remoteSearchHits) {
      if (!isJobListItem(jobsById.get(hit.id) ?? hit) || seen.has(hit.id) || archivedIds.has(hit.id)) continue;
      seen.add(hit.id);
      merged.push(jobsById.get(hit.id) ?? hit);
    }
    return reconcileHistory(merged);
  }, [archivedIds, jobs, projectNames, remoteSearchHits, searchActive, trimmedQuery]);

  const { refetch: refetchJobs } = jobsQuery;
  const handleRefresh = useCallback(async () => {
    if (offline || !signedIn || isAnonymous) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await Promise.allSettled([
      refetchJobs({ cancelRefetch: false }),
      queryClient
        .fetchQuery({ queryKey: queryKeys.projects, queryFn: fetchProjects })
        .then((rows) => setProjects(rows)),
    ]);
  }, [isAnonymous, refetchJobs, offline, queryClient, signedIn]);

  const handleEmptyRefresh = useCallback(() => {
    setEmptyRefreshing(true);
    void handleRefresh().finally(() => {
      setEmptyRefreshing(false);
    });
  }, [handleRefresh]);

  const handleOpenJob = useCallback(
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

  const handleNewJob = useCallback(() => {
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

  const updateJobInCache = useCallback(
    (
      jobId: string,
      updater: (chat: ChatListItem) => ChatListItem | null,
    ): JobsInfiniteData | undefined => {
      const previous = queryClient.getQueryData<JobsInfiniteData>(
        queryKeys.jobs,
      );
      // On native the history writer patches jobs and enqueues atomically.
      if (hasStore()) return previous;
      queryClient.setQueryData<JobsInfiniteData>(queryKeys.jobs, (current) => {
        if (!current) return current;
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            chats: page.chats.flatMap((chat) => {
              if (chat.id !== jobId) return [chat];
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
    (job: ChatListItem) => {
      Alert.alert(
        "Archive job?",
        "This removes the job thread and cannot be undone.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Archive",
            style: "destructive",
            onPress: () => {
              const previous = updateJobInCache(job.id, () => null);
              setArchivedIds((ids) => new Set(ids).add(job.id));
              void deleteChat(job.id)
                .then(() => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.jobs,
                  });
                })
                .catch(() => {
                  setArchivedIds((ids) => {
                    const next = new Set(ids);
                    next.delete(job.id);
                    return next;
                  });
                  if (previous) {
                    queryClient.setQueryData(queryKeys.jobs, previous);
                  }
                  Alert.alert(
                    "Could not archive job",
                    "Check your connection and try again.",
                  );
                });
            },
          },
        ],
      );
    },
    [deleteChat, queryClient, updateJobInCache],
  );

  const handleMoveToProject = useCallback((job: ChatListItem) => {
    void Haptics.selectionAsync().catch(() => {});
    setProjectTargetId(job.id);
    setProjectPickerOpen(true);
  }, []);

  const applyProjectLink = useCallback(
    (
      jobId: string,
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
      const previous = updateJobInCache(jobId, (chat) => ({
        ...chat,
        projectId,
      }));
      void setChatProject(jobId, projectId)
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
    [queryClient, setChatProject, updateJobInCache],
  );

  const handleRemoveFromProject = useCallback(
    (job: ChatListItem) => {
      void Haptics.selectionAsync().catch(() => {});
      applyProjectLink(job.id, null);
    },
    [applyProjectLink],
  );

  const saveName = useCallback(
    (job: ChatListItem, value?: string) => {
      const next = value?.trim();
      if (!next || next === job.title) return;
      const previous = updateJobInCache(job.id, (chat) => ({ ...chat, title: next }));
      void renameChat(job.id, next)
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
        })
        .catch(() => {
          if (previous) queryClient.setQueryData(queryKeys.jobs, previous);
          Alert.alert("Could not rename job", "Please try again.");
        });
    },
    [queryClient, renameChat, updateJobInCache],
  );

  const handleRename = useCallback(
    (job: ChatListItem) => {
      if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
        Alert.prompt(
          "Rename job",
          undefined,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Save",
              onPress: (value?: string) => saveName(job, value),
            },
          ],
          "plain-text",
          job.title,
        );
        return;
      }
      setRenameTitle(job.title);
      setRenameTarget(job);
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
    [
      handleArchive,
      handleMoveToProject,
      handleRemoveFromProject,
      handleRename,
    ],
  );

  const showSearchBar = segment === "active" && (jobs.length > 0 || searchActive);

  return (
    <View style={{ flex: 1 }}>
      <View className="px-4 pb-2">
        <View
          accessibilityRole="tablist"
          className="flex-row rounded-[14px] bg-muted/85 p-1"
        >
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === "active" }}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setSegment("active");
            }}
            className={
              segment === "active"
                ? "min-h-11 flex-1 items-center justify-center rounded-[10px] bg-card"
                : "min-h-11 flex-1 items-center justify-center rounded-[10px]"
            }
          >
            <Text
              variant="secondary"
              weight={segment === "active" ? "semibold" : "medium"}
              tone={segment === "active" ? "default" : "muted"}
            >
              Active{jobs.length > 0 ? ` (${jobs.length}${jobsQuery.hasNextPage ? "+" : ""})` : ""}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === "scheduled" }}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setSegment("scheduled");
            }}
            className={
              segment === "scheduled"
                ? "min-h-11 flex-1 items-center justify-center rounded-[10px] bg-card"
                : "min-h-11 flex-1 items-center justify-center rounded-[10px]"
            }
          >
            <Text
              variant="secondary"
              weight={segment === "scheduled" ? "semibold" : "medium"}
              tone={segment === "scheduled" ? "default" : "muted"}
            >
              Scheduled{scheduledCount > 0 ? ` (${scheduledCount})` : ""}
            </Text>
          </Pressable>
        </View>
      </View>

      {segment === "scheduled" ? (
        <AutomationsHubBody scrollable basePath="/scheduled-jobs" />
      ) : (
        <>
          {showSearchBar ? (
            <SearchField
              accessibilityLabel="Search jobs"
              placeholder="Search jobs"
              returnKeyType="search"
              value={searchQuery}
              onChangeText={setSearchQuery}
              containerStyle={{
                marginHorizontal: 16,
                marginBottom: 8,
              }}
            />
          ) : null}

          {jobs.length > 0 && offline ? <OfflineBanner compact /> : null}
          {jobsQuery.isError && !offline && jobs.length > 0 ? (
            <RetryBanner message="Couldn’t refresh jobs." onPress={handleRefresh} />
          ) : null}
          {searchFailed && displayedJobs.length > 0 ? (
            <Text variant="caption" tone="muted" className="px-5 pb-2">
              Search unavailable. Showing saved matches.
            </Text>
          ) : null}
          {!signedIn || isAnonymous ? (
            <Text variant="secondary" tone="muted" className="p-5 text-center">
              Sign in to view jobs.
            </Text>
          ) : offline && jobs.length === 0 ? (
            <ErrorState variant="offline" message="Reconnect to check for jobs." />
          ) : jobsQuery.isError && jobs.length === 0 ? (
            <ErrorState message="Couldn’t load jobs." onRetry={handleRefresh} />
          ) : jobsQuery.isPending && jobs.length === 0 ? (
            <View className="flex-1 items-center justify-center px-6">
              <ActivityIndicator />
            </View>
          ) : jobs.length === 0 && !searchActive ? (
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
                graphic={<JobsIllustration />}
                title="No jobs yet"
                description="Give Pearl a longer task to work on in the background. Come back here to check progress or reply."
                action={{ label: "New job", onPress: handleNewJob }}
                secondaryAction={{
                  label: "Scheduled Jobs",
                  icon: ClockIcon,
                  onPress: () => setSegment("scheduled"),
                }}
              />
            </ScrollView>
          ) : displayedJobs.length === 0 ? (
            <View className="flex-1 items-center justify-center px-8 pb-24">
              {searchLoading ? (
                <ActivityIndicator />
              ) : (
                <Text variant="secondary" tone="muted" className="text-center">
                  {searchFailed
                    ? "Search unavailable. No matches in saved jobs."
                    : offline ? "No matches in saved jobs." : "No matching jobs"}
                </Text>
              )}
            </View>
          ) : (
            <JobsList
              jobs={displayedJobs}
              projectNames={projectNames}
              contentBottom={contentBottom}
              hasNextPage={!offline && !searchActive && Boolean(jobsQuery.hasNextPage)}
              isFetchingNextPage={!searchActive && jobsQuery.isFetchingNextPage}
              onLoadMore={() => {
                if (
                  !searchActive &&
                  jobsQuery.hasNextPage &&
                  !jobsQuery.isFetchingNextPage
                ) {
                  void jobsQuery.fetchNextPage();
                }
              }}
              onRefresh={handleRefresh}
              onOpenJob={handleOpenJob}
              actions={actions}
            />
          )}
        </>
      )}

      {renameTarget && (
        <SettingsEditSheet open title="Rename job" onClose={() => setRenameTarget(null)}>
          <TextField autoFocus accessibilityLabel="Job title" value={renameTitle} onChangeText={setRenameTitle} />
          <Button
            label="Save"
            disabled={!renameTitle.trim()}
            onPress={() => {
              saveName(renameTarget, renameTitle);
              setRenameTarget(null);
            }}
          />
        </SettingsEditSheet>
      )}
      <ProjectPickerModal
        open={projectPickerOpen}
        description="Pick an existing project or create a new one to link this job."
        onClose={() => {
          setProjectPickerOpen(false);
          setProjectTargetId(null);
        }}
        onSelect={(project) => {
          const jobId = projectTargetId;
          setProjectPickerOpen(false);
          setProjectTargetId(null);
          if (!jobId) return;
          applyProjectLink(jobId, project);
        }}
      />
    </View>
  );
}
