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
import {
  ClockIcon,
  FileSearchIcon,
  RepeatIcon,
  ZapIcon,
} from "lucide-react-native";

import { AutomationsHubBody } from "@/components/automations/automations-hub-body";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { JobsList } from "@/components/jobs/jobs-list";
import type { JobsListActionHandlers } from "@/components/jobs/jobs-list-types";
import { JobsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { useAuth } from "@/src/auth";
import { fetchAutomations } from "@/src/automations-client";
import { useActiveChat, useChatList } from "@/src/chat-context";
import {
  listChats,
  searchChats,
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
  const { selectChat, newChat } = useActiveChat();
  const { chats: liveChats, deleteChat, renameChat, setChatProject } =
    useChatList();
  const queryClient = useQueryClient();

  const [projects, setProjects] = useState<
    readonly { readonly id: string; readonly name: string }[] | null
  >(null);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectTargetId, setProjectTargetId] = useState<string | null>(null);
  const [emptyRefreshing, setEmptyRefreshing] = useState(false);
  const [segment, setSegment] = useState<"active" | "scheduled">("active");

  const automationsCountQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: signedIn && !isAnonymous,
  });
  const scheduledCount = (automationsCountQuery.data ?? []).filter(
    (item) => item.enabled,
  ).length;

  const [searchQuery, setSearchQuery] = useState("");
  const [remoteSearchHits, setRemoteSearchHits] = useState<
    readonly ChatListItem[] | null
  >(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const searchGenRef = useRef(0);
  const lastFocusRefetchRef = useRef(0);

  const trimmedQuery = searchQuery.trim();
  const searchActive = trimmedQuery.length > 0;

  const projectNames = useMemo(
    () =>
      new Map(
        [...(projects ?? [])].map((project) => [project.id, project.name]),
      ),
    [projects],
  );

  const jobsQuery = useInfiniteQuery({
    queryKey: queryKeys.jobs,
    queryFn: ({ pageParam }) =>
      listChats(pageParam ?? null, { mode: "durable" }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: signedIn && !isAnonymous,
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
      if (!signedIn || isAnonymous) return;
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
    }, [isAnonymous, queryClient, signedIn]),
  );

  // Merge live chat-context presence (e.g. instant read/working transitions)
  // onto the paginated durable jobs list.
  const liveById = useMemo(
    () => new Map(liveChats.map((chat) => [chat.id, chat])),
    [liveChats],
  );

  const jobs = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatListItem[] = [];
    for (const page of jobsQuery.data?.pages ?? []) {
      for (const item of page.chats) {
        if (item.mode === "quick") continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const live = liveById.get(item.id);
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
    return out;
  }, [jobsQuery.data, liveById]);

  useEffect(() => {
    if (!searchActive || !signedIn || isAnonymous) {
      searchGenRef.current += 1;
      setRemoteSearchHits(null);
      setSearchLoading(false);
      return;
    }

    const gen = ++searchGenRef.current;
    setSearchLoading(true);
    const timer = setTimeout(() => {
      void searchChats(trimmedQuery)
        .then((hits) => {
          if (gen !== searchGenRef.current) return;
          setRemoteSearchHits(
            hits
              .filter((hit) => hit.mode !== "quick")
              .map((hit) => ({
                id: hit.id,
                title: hit.title,
                updatedAt: hit.updatedAt,
                projectId: hit.projectId,
                waitingForInput: hit.waitingForInput,
                presence: hit.presence,
                ...(hit.mode ? { mode: hit.mode } : {}),
              })),
          );
        })
        .catch(() => {
          if (gen !== searchGenRef.current) return;
          setRemoteSearchHits([]);
        })
        .finally(() => {
          if (gen !== searchGenRef.current) return;
          setSearchLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [isAnonymous, searchActive, signedIn, trimmedQuery]);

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
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      merged.push(jobsById.get(hit.id) ?? hit);
    }
    return merged;
  }, [jobs, projectNames, remoteSearchHits, searchActive, trimmedQuery]);

  const handleRefresh = useCallback(async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await Promise.allSettled([
      jobsQuery.refetch(),
      signedIn && !isAnonymous
        ? queryClient
            .fetchQuery({
              queryKey: queryKeys.projects,
              queryFn: fetchProjects,
            })
            .then((rows) => setProjects(rows))
        : Promise.resolve(),
    ]);
  }, [isAnonymous, jobsQuery, queryClient, signedIn]);

  const handleEmptyRefresh = useCallback(() => {
    setEmptyRefreshing(true);
    void handleRefresh().finally(() => {
      setEmptyRefreshing(false);
    });
  }, [handleRefresh]);

  const handleOpenJob = useCallback(
    (item: ChatListItem) => {
      void Haptics.selectionAsync().catch(() => {});
      void selectChat(item.id, { switchToChatTab: false }).then(() => {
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
    newChat();
    router.push({
      pathname: "/chat",
      params: { mode: "job" },
    });
  }, [isAnonymous, newChat, onStartNewJob]);

  const handleScheduledJobs = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    router.push("/scheduled-jobs" as never);
  }, []);

  const updateJobInCache = useCallback(
    (
      jobId: string,
      updater: (chat: ChatListItem) => ChatListItem | null,
    ): JobsInfiniteData | undefined => {
      const previous = queryClient.getQueryData<JobsInfiniteData>(
        queryKeys.jobs,
      );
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
              void Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Success,
              ).catch(() => {});
              const previous = updateJobInCache(job.id, () => null);
              setRemoteSearchHits((current) =>
                current ? current.filter((item) => item.id !== job.id) : current,
              );
              void deleteChat(job.id)
                .then(() => {
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.jobs,
                  });
                })
                .catch(() => {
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
              onPress: (value?: string) => {
                const next = value?.trim();
                if (!next || next === job.title) return;
                const previous = updateJobInCache(job.id, (chat) => ({
                  ...chat,
                  title: next,
                }));
                void renameChat(job.id, next)
                  .then(() => {
                    void queryClient.invalidateQueries({
                      queryKey: queryKeys.jobs,
                    });
                  })
                  .catch(() => {
                    if (previous) {
                      queryClient.setQueryData(queryKeys.jobs, previous);
                    }
                    Alert.alert(
                      "Could not rename job",
                      "Check your connection and try again.",
                    );
                  });
              },
            },
          ],
          "plain-text",
          job.title,
        );
        return;
      }
      Alert.alert("Rename", "Renaming is available on iOS.");
    },
    [queryClient, renameChat, updateJobInCache],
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
                ? "flex-1 items-center justify-center rounded-[10px] bg-card py-1.5"
                : "flex-1 items-center justify-center rounded-[10px] py-1.5"
            }
          >
            <Text
              variant="secondary"
              weight={segment === "active" ? "semibold" : "medium"}
              tone={segment === "active" ? "default" : "muted"}
            >
              Active{jobs.length > 0 ? ` (${jobs.length})` : ""}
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
                ? "flex-1 items-center justify-center rounded-[10px] bg-card py-1.5"
                : "flex-1 items-center justify-center rounded-[10px] py-1.5"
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

          {jobsQuery.isPending && jobs.length === 0 ? (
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
                description="Durable threads where Pearl works in the background on longer multi-step requests."
                points={[
                  {
                    icon: FileSearchIcon,
                    text: "Tackle deep research, files, and multi-step work without waiting on screen.",
                  },
                  {
                    icon: ZapIcon,
                    text: "Pearl pauses for your approval when an action needs a quick confirmation.",
                  },
                  {
                    icon: RepeatIcon,
                    text: "Run recurring tasks automatically on a schedule with Scheduled Jobs.",
                  },
                ]}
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
                  No matching jobs
                </Text>
              )}
            </View>
          ) : (
            <JobsList
              jobs={displayedJobs}
              projectNames={projectNames}
              contentBottom={contentBottom}
              hasNextPage={!searchActive && Boolean(jobsQuery.hasNextPage)}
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
