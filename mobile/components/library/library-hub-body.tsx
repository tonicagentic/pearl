import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementRef,
} from "react";
import {
  Alert,
  Pressable,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router, usePathname } from "expo-router";
import { LibraryQuoteEditor } from "./library-quote-editor";
import { LibraryUpload } from "./library-upload";
import { KeepOfflineButton } from "./keep-offline-button";
import {
  BookmarkIcon,
  EllipsisIcon,
  FileIcon,
  FileTextIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AgentTemplateList } from "@/components/home/agent-template-browser";
import { LibraryImageThumb } from "@/components/library/library-image-thumb";
import { LibraryListRow } from "@/components/library/library-list-row";
import {
  LibraryImageViewer,
  measureViewerOrigin,
  type ViewerOrigin,
} from "@/components/library/library-image-viewer";
import { usePearlDrawer } from "@/components/navigation/drawer-context";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Icon } from "@/components/ui/icon";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { PillChip } from "@/components/ui/pill-chip";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import {
  deleteArtifact,
  isTextArtifact,
  shareArtifact,
  listArtifacts,
  type ArtifactDto,
  type ProjectArtifactLinkDto,
} from "@/src/artifacts-client";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { createNote as addNote } from "@/src/offline/workspace-cache";
import { fetchAllGoals } from "@/src/goals-client";
import { usePearlMutedBackground } from "@/src/navigation-theme";
import {
  fetchAllNotes,
  type NoteSummaryDto,
} from "@/src/notes-client";
import { useNetworkStatus } from "@/src/network-status";
import { fetchProjects } from "@/src/projects-client";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  deleteQuote,
  listQuotes,
  publishQuotes,
  type QuoteDto,
} from "@/src/quotes-client";
import { setPendingQuoteScroll } from "@/src/pending-quote-scroll";
import {
  formatLibraryListDate,
  libraryEmptyCopy,
  scopeFilterLabel,
  type KindFilter,
  type ScopeFilter,
  type LibraryCreateNoteBind,
} from "./library-format";
export type { LibraryCreateNoteBind };

/** Main strip stays Space-short; Templates lives in the filter menu. */
const LIBRARY_KIND_TABS: readonly PillSubnavTab<
  Exclude<KindFilter, "templates">
>[] = [
  { key: "all", label: "All" },
  { key: "notes", label: "Documents" },
  { key: "files", label: "Files" },
  { key: "images", label: "Images" },
  { key: "quotes", label: "Quotes" },
];


const LIBRARY_STALE_MS = 60_000;


/**
 * Shared Library hub body (kind pills, compact scope filter, flat list).
 * Used by the drawer Library screen.
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function LibraryHubBody({
  scrollable = false,
  searchActive = false,
  searchQuery = "",
  initialKind = "all",
  initialItem,
  onCreateNoteBind,
  contentBottom,
}: {
  readonly scrollable?: boolean;
  readonly searchActive?: boolean;
  readonly searchQuery?: string;
  readonly initialKind?: KindFilter;
  readonly initialItem?: string;
  readonly onCreateNoteBind?: (bind: LibraryCreateNoteBind) => void;
  readonly contentBottom?: number;
} = {}) {
  const queryClient = useQueryClient();
  const { onSelectChatFromDrawer } = usePearlDrawer();
  const { offline } = useNetworkStatus();
  const fromMore = usePathname() === "/more/library";
  const [filter, setFilter] = useState<KindFilter>(initialKind);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [busyQuoteId, setBusyQuoteId] = useState<string | null>(null);
  const [editingQuote, setEditingQuote] = useState<QuoteDto | null>();
  const [creatingNote, setCreatingNote] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [viewerOrigin, setViewerOrigin] = useState<ViewerOrigin | null>(null);
  const rowRefs = useRef(new Map<string, ElementRef<typeof View> | null>());
  const mutedColor = usePearlMutedBackground();

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const matchesSearch = useCallback(
    (...parts: readonly (string | null | undefined)[]) => {
      if (!searchActive) return true;
      const needle = deferredSearchQuery.trim().toLowerCase();
      if (!needle) return true;
      return parts.some((part) =>
        (part ?? "").toLowerCase().includes(needle),
      );
    },
    [searchActive, deferredSearchQuery],
  );

  const libraryQuery = useQuery({
    queryKey: queryKeys.library,
    queryFn: listArtifacts,
    staleTime: LIBRARY_STALE_MS,
  });

  const quotesQuery = useQuery({
    queryKey: queryKeys.quotes,
    queryFn: () => listQuotes(),
    staleTime: LIBRARY_STALE_MS,
  });

  const notesQuery = useQuery({
    queryKey: queryKeys.notes,
    queryFn: fetchAllNotes,
    staleTime: LIBRARY_STALE_MS,
  });

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: LIBRARY_STALE_MS,
  });

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: fetchAllGoals,
    staleTime: LIBRARY_STALE_MS,
  });

  const items = libraryQuery.data?.artifacts ?? null;
  const quotes = quotesQuery.data ?? null;
  const notes = notesQuery.data ?? null;
  const projectLinks = useMemo(
    () => libraryQuery.data?.projectLinks ?? [],
    [libraryQuery.data],
  );
  const loadError =
    libraryQuery.error ??
    quotesQuery.error ??
    notesQuery.error ??
    projectsQuery.error ??
    goalsQuery.error;
  const showError = showQueryErrorBanner(offline, loadError);
  const offlineEmpty = (() => {
    if (!offline) return false;
    switch (filter) {
      case "templates":
        return false;
      case "notes":
        return notes === null && !notesQuery.isFetching;
      case "files":
      case "images":
        return items === null && !libraryQuery.isFetching;
      case "quotes":
        return quotes === null && !quotesQuery.isFetching;
      case "all": {
        const activeQueries =
          scopeFilter === "all"
            ? [
                { hasData: items !== null, isFetching: libraryQuery.isFetching },
                { hasData: quotes !== null, isFetching: quotesQuery.isFetching },
                { hasData: notes !== null, isFetching: notesQuery.isFetching },
              ]
            : [
                { hasData: items !== null, isFetching: libraryQuery.isFetching },
                { hasData: notes !== null, isFetching: notesQuery.isFetching },
              ];
        return (
          activeQueries.every((query) => !query.hasData) &&
          activeQueries.every((query) => !query.isFetching)
        );
      }
    }
  })();
  const pending = (() => {
    // A paused query with no data remains pending until the radio returns.
    // Show the rows we do have, including newly added files and quotes.
    if (offline || offlineEmpty) return false;
    switch (filter) {
      case "templates":
        return false;
      case "notes":
        return notes === null && notesQuery.isPending;
      case "files":
      case "images":
        return items === null && libraryQuery.isPending;
      case "quotes":
        return quotes === null && quotesQuery.isPending;
      case "all": {
        const activeQueries =
          scopeFilter === "all"
            ? [
                { hasData: items !== null, isPending: libraryQuery.isPending },
                { hasData: quotes !== null, isPending: quotesQuery.isPending },
                { hasData: notes !== null, isPending: notesQuery.isPending },
              ]
            : [
                { hasData: items !== null, isPending: libraryQuery.isPending },
                { hasData: notes !== null, isPending: notesQuery.isPending },
              ];
        return (
          activeQueries.every((query) => !query.hasData) &&
          activeQueries.some((query) => query.isPending)
        );
      }
    }
  })();

  const deleteMutation = useMutation({
    networkMode: "always",
    mutationFn: deleteArtifact,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.library });
    },
  });

  const deleteQuoteMutation = useMutation({
    networkMode: "always",
    mutationFn: deleteQuote,
    onSuccess: () => {
      publishQuotes(queryClient, queryClient.getQueryData<QuoteDto[]>(queryKeys.quotes) ?? []);
      void queryClient.invalidateQueries({ queryKey: queryKeys.quotes });
    },
  });

  const projectOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      byId.set(project.id, project.name);
    }
    for (const link of projectLinks) {
      if (!byId.has(link.projectId)) {
        byId.set(link.projectId, link.projectName);
      }
    }
    return [...byId.entries()]
      .map(([projectId, projectName]) => ({ projectId, projectName }))
      .sort((a, b) => a.projectName.localeCompare(b.projectName));
  }, [projectLinks, projectsQuery.data]);

  const goalOptions = useMemo(() => {
    return [...(goalsQuery.data ?? [])]
      .map((goal) => ({
        goalId: goal.id,
        title: goal.title,
        projectId: goal.projectId,
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [goalsQuery.data]);

  const linkedPathnames = useMemo(() => {
    const set = new Set<string>();
    for (const link of projectLinks) set.add(link.pathname);
    return set;
  }, [projectLinks]);

  const pathnamesForScope = useMemo(() => {
    if (scopeFilter === "all" || scopeFilter === "unlinked") return null;
    if ("projectId" in scopeFilter) {
      const set = new Set<string>();
      for (const link of projectLinks) {
        if (link.projectId === scopeFilter.projectId) {
          set.add(link.pathname);
        }
      }
      return set;
    }
    const goal = goalOptions.find((row) => row.goalId === scopeFilter.goalId);
    if (!goal?.projectId) return new Set<string>();
    const set = new Set<string>();
    for (const link of projectLinks) {
      if (link.projectId === goal.projectId) set.add(link.pathname);
    }
    return set;
  }, [goalOptions, projectLinks, scopeFilter]);

  const scopedNotes = useMemo(() => {
    if (
      filter === "files" ||
      filter === "images" ||
      filter === "quotes" ||
      filter === "templates"
    ) {
      return [];
    }
    const rows = notes ?? [];
    return rows.filter((note) => {
      if (scopeFilter === "unlinked") {
        if (note.projectId != null || note.goalId != null) return false;
      } else if (
        typeof scopeFilter === "object" &&
        "projectId" in scopeFilter
      ) {
        if (note.projectId !== scopeFilter.projectId) return false;
      } else if (typeof scopeFilter === "object" && "goalId" in scopeFilter) {
        if (note.goalId !== scopeFilter.goalId) return false;
      }
      return matchesSearch(note.title, note.projectName);
    });
  }, [filter, notes, scopeFilter, matchesSearch]);

  const visible = useMemo(() => {
    if (
      filter === "quotes" ||
      filter === "templates" ||
      filter === "notes"
    ) {
      return [];
    }
    const rows = items ?? [];
    return rows.filter((item) => {
      if (filter === "images" && item.kind !== "image") return false;
      if (filter === "files" && item.kind !== "file") return false;
      if (scopeFilter === "unlinked") {
        if (linkedPathnames.has(item.pathname)) return false;
      } else if (pathnamesForScope) {
        if (!pathnamesForScope.has(item.pathname)) return false;
      }
      return matchesSearch(item.basename);
    }).sort((a, b) => Number(b.pathname === initialItem) - Number(a.pathname === initialItem));
  }, [
    items,
    initialItem,
    filter,
    scopeFilter,
    linkedPathnames,
    pathnamesForScope,
    matchesSearch,
  ]);

  const visibleQuotes = useMemo(() => {
    if (scopeFilter !== "all") return [];
    if (
      filter === "files" ||
      filter === "images" ||
      filter === "templates" ||
      filter === "notes"
    ) {
      return [];
    }
    const rows = quotes ?? [];
    return rows.filter((quote) => matchesSearch(quote.text, quote.chatTitle))
      .sort((a, b) => Number(b.id === initialItem) - Number(a.id === initialItem));
  }, [quotes, filter, scopeFilter, matchesSearch, initialItem]);

  const showTemplates = filter === "templates" && scopeFilter === "all";

  const images = useMemo(
    () => visible.filter((item) => item.kind === "image"),
    [visible],
  );
  const files = useMemo(
    () => visible.filter((item) => item.kind !== "image"),
    [visible],
  );

  const openFile = useCallback((item: ArtifactDto) => {
    if (item.kind === "image") return;
    if (isTextArtifact(item.basename) && isEditableCanvasPath(item.basename)) {
      router.push({
        pathname: "/library/file",
        params: { pathname: item.pathname },
      });
      return;
    }
    void (async () => {
      setBusyPath(item.pathname);
      try {
        await shareArtifact(item);
      } catch (cause) {
        Alert.alert(
          "Could not open",
          cause instanceof Error ? cause.message : "Try again.",
        );
      } finally {
        setBusyPath(null);
      }
    })();
  }, []);

  const openNote = useCallback(({ id }: Pick<NoteSummaryDto, "id">) => {
    router.push(fromMore
      ? { pathname: "/note/[id]", params: { id } }
      : { pathname: "/notes/[id]", params: { id, returnTo: "/library" } });
  }, [fromMore]);

  const { enqueueMutation } = useOfflineSyncStatus();
  const createNote = useCallback(() => {
    if (creatingNote) return;
    setCreatingNote(true);
    const projectId =
      typeof scopeFilter === "object" && "projectId" in scopeFilter
        ? scopeFilter.projectId
        : undefined;
    const goalId =
      typeof scopeFilter === "object" && "goalId" in scopeFilter
        ? scopeFilter.goalId
        : undefined;
    void addNote(queryClient, enqueueMutation, {
      ...(projectId ? { projectId } : {}),
      ...(goalId ? { goalId } : {}),
    })
      .then((created) => {
        openNote(created);
      })
      .catch((cause) => {
        Alert.alert(
          "Could not create note",
          cause instanceof Error ? cause.message : "Try again.",
        );
      })
      .finally(() => setCreatingNote(false));
  }, [creatingNote, enqueueMutation, openNote, queryClient, scopeFilter]);

  useEffect(() => {
    onCreateNoteBind?.({ createNote, creatingNote });
  }, [onCreateNoteBind, createNote, creatingNote]);

  const openImageViewer = useCallback(
    async (item: ArtifactDto, index: number) => {
      const node = rowRefs.current.get(item.pathname);
      const origin = await measureViewerOrigin(
        node && typeof node.measureInWindow === "function" ? node : null,
      );
      setViewerOrigin(origin);
      setViewerIndex(index);
    },
    [],
  );

  const scopeChipLabel =
    filter === "templates"
      ? "Templates"
      : scopeFilterLabel(scopeFilter, projectOptions, goalOptions);

  const openScopeMenu = useCallback(() => {
    const buttons: {
      text: string;
      style?: "cancel" | "destructive" | "default";
      onPress?: () => void;
    }[] = [
      {
        text: "All",
        onPress: () => {
          setFilter((current) =>
            current === "templates" ? "all" : current,
          );
          setScopeFilter("all");
        },
      },
      {
        text: "Unlinked",
        onPress: () => {
          setFilter((current) =>
            current === "templates" ? "all" : current,
          );
          setScopeFilter("unlinked");
        },
      },
      ...projectOptions.map((project) => ({
        text: project.projectName,
        onPress: () => {
          setFilter((current) =>
            current === "templates" ? "all" : current,
          );
          setScopeFilter({ projectId: project.projectId });
        },
      })),
      ...goalOptions.map((goal) => ({
        text: goal.title,
        onPress: () => {
          setFilter((current) =>
            current === "templates" ? "all" : current,
          );
          setScopeFilter({ goalId: goal.goalId });
        },
      })),
      {
        text: "Templates",
        onPress: () => {
          setScopeFilter("all");
          setFilter("templates");
        },
      },
      { text: "Cancel", style: "cancel" },
    ];
    Alert.alert("Filter", undefined, buttons);
  }, [goalOptions, projectOptions]);

  const closeImageViewer = useCallback(() => {
    setViewerIndex(null);
    setViewerOrigin(null);
  }, []);

  const confirmDelete = useCallback(
    (item: ArtifactDto) => {
      Alert.alert("Delete from library?", item.basename, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyPath(item.pathname);
              const snapshot = libraryQuery.data;
              queryClient.setQueryData<{
                artifacts: readonly ArtifactDto[];
                projectLinks: readonly ProjectArtifactLinkDto[];
              }>(queryKeys.library, (current) =>
                current
                  ? {
                      artifacts: current.artifacts.filter(
                        (row) => row.pathname !== item.pathname,
                      ),
                      projectLinks: current.projectLinks.filter(
                        (row) => row.pathname !== item.pathname,
                      ),
                    }
                  : current,
              );
              try {
                await deleteMutation.mutateAsync(item.pathname);
              } catch (cause) {
                if (snapshot) {
                  queryClient.setQueryData(queryKeys.library, snapshot);
                }
                Alert.alert(
                  "Could not delete",
                  cause instanceof Error ? cause.message : "Try again.",
                );
              } finally {
                setBusyPath(null);
              }
            })();
          },
        },
      ]);
    },
    [deleteMutation, libraryQuery.data, queryClient],
  );

  const confirmDeleteQuote = useCallback(
    (quote: QuoteDto) => {
      Alert.alert("Delete quote?", undefined, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyQuoteId(quote.id);
              const snapshot = quotesQuery.data;
              queryClient.setQueryData<readonly QuoteDto[]>(
                queryKeys.quotes,
                (current) =>
                  current
                    ? current.filter((row) => row.id !== quote.id)
                    : current,
              );
              try {
                await deleteQuoteMutation.mutateAsync(quote.id);
              } catch (cause) {
                if (snapshot) {
                  queryClient.setQueryData(queryKeys.quotes, snapshot);
                }
                Alert.alert(
                  "Could not delete",
                  cause instanceof Error ? cause.message : "Try again.",
                );
              } finally {
                setBusyQuoteId(null);
              }
            })();
          },
        },
      ]);
    },
    [deleteQuoteMutation, queryClient, quotesQuery.data],
  );

  const quoteMenu = useCallback((quote: QuoteDto) => {
    Alert.alert("Quote", quote.text, [
      { text: "Edit", onPress: () => setEditingQuote(quote) },
      { text: "Delete", style: "destructive", onPress: () => confirmDeleteQuote(quote) },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [confirmDeleteQuote]);

  const openQuoteChat = useCallback(
    (quote: QuoteDto) => {
      if (!quote.chatId) return;
      if (quote.messageId) {
        setPendingQuoteScroll({
          chatId: quote.chatId,
          messageId: quote.messageId,
        });
      }
      void onSelectChatFromDrawer(quote.chatId);
    },
    [onSelectChatFromDrawer],
  );

  const empty =
    scopedNotes.length === 0 &&
    visible.length === 0 &&
    visibleQuotes.length === 0 &&
    !showTemplates;

  type LibraryRow =
    | { readonly type: "templates" }
    | { readonly type: "empty" }
    | { readonly type: "note"; readonly note: NoteSummaryDto }
    | { readonly type: "quote"; readonly quote: QuoteDto }
    | {
        readonly type: "image";
        readonly item: ArtifactDto;
        readonly index: number;
      }
    | { readonly type: "file"; readonly item: ArtifactDto };

  const libraryRows = useMemo((): readonly LibraryRow[] => {
    if (pending) return [];
    if (showTemplates) return [{ type: "templates" }];
    if (empty) return [{ type: "empty" }];

    if (filter !== "all") {
      const rows: LibraryRow[] = [];
      for (const note of scopedNotes) rows.push({ type: "note", note });
      for (const quote of visibleQuotes) rows.push({ type: "quote", quote });
      images.forEach((item, index) => {
        rows.push({ type: "image", item, index });
      });
      for (const item of files) rows.push({ type: "file", item });
      return rows;
    }

    type Dated = {
      readonly at: number;
      readonly row: LibraryRow;
    };
    const dated: Dated[] = [];
    for (const note of scopedNotes) {
      dated.push({
        at: new Date(note.updatedAt).getTime(),
        row: { type: "note", note },
      });
    }
    for (const quote of visibleQuotes) {
      dated.push({
        at: new Date(quote.createdAt).getTime(),
        row: { type: "quote", quote },
      });
    }
    images.forEach((item, index) => {
      dated.push({
        at: new Date(item.uploadedAt).getTime(),
        row: { type: "image", item, index },
      });
    });
    for (const item of files) {
      dated.push({
        at: new Date(item.uploadedAt).getTime(),
        row: { type: "file", item },
      });
    }
    dated.sort((a, b) => b.at - a.at);
    return dated.map((entry) => entry.row);
  }, [
    empty,
    files,
    filter,
    images,
    pending,
    scopedNotes,
    showTemplates,
    visibleQuotes,
  ]);

  const renderLibraryRow = useCallback(
    ({ item }: { item: LibraryRow }) => {
      switch (item.type) {
        case "templates":
          return (
            <View className="py-2">
              <Text variant="secondary" tone="muted" className="mb-3">
                Add a ready-made role into one of your projects.
              </Text>
              <AgentTemplateList
                onSelect={(slug) => {
                  router.push(
                    `/agent-directory/${encodeURIComponent(slug)}` as never,
                  );
                }}
              />
            </View>
          );
        case "empty":
          if (showError) return null;
          return (
            <EmptyState
              text={libraryEmptyCopy({
                hasItems: (items?.length ?? 0) > 0,
                hasQuotes: (quotes?.length ?? 0) > 0,
                hasNotes: (notes?.length ?? 0) > 0,
                searching: searchActive,
                offline,
                filter,
                scopeFilter,
              })}
              className="py-8"
            />
          );
        case "note": {
          const subtitle = [
            formatLibraryListDate(item.note.updatedAt),
            scopeFilter === "all" && item.note.projectName
              ? item.note.projectName
              : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <LibraryListRow
              title={item.note.title || "Untitled"}
              subtitle={subtitle}
              onPress={() => openNote(item.note)}
              icon={
                <Icon
                  as={FileTextIcon}
                  className="size-5 text-muted-foreground"
                />
              }
            />
          );
        }
        case "quote":
          return (
            <LibraryListRow
              title={item.quote.text}
              subtitle={[
                formatLibraryListDate(item.quote.createdAt),
                item.quote.chatTitle,
              ]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => {
                if (item.quote.chatId) openQuoteChat(item.quote);
                else setEditingQuote(item.quote);
              }}
              onLongPress={() => quoteMenu(item.quote)}
              busy={busyQuoteId === item.quote.id}
              icon={
                <Icon
                  as={BookmarkIcon}
                  className="size-5 text-muted-foreground"
                />
              }
              trailing={
                busyQuoteId === item.quote.id ? undefined : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Quote options"
                    hitSlop={8}
                    onPress={() => quoteMenu(item.quote)}
                    className="p-1"
                  >
                    <Icon
                      as={EllipsisIcon}
                      className="size-4 text-muted-foreground"
                    />
                  </Pressable>
                )
              }
            />
          );
        case "image":
          return (
            <View
              ref={(node) => {
                rowRefs.current.set(item.item.pathname, node);
              }}
            >
              <LibraryListRow
                title={item.item.basename}
                subtitle={formatLibraryListDate(item.item.uploadedAt)}
                onPress={() => void openImageViewer(item.item, item.index)}
                onLongPress={() => confirmDelete(item.item)}
                icon={
                  <LibraryImageThumb
                    pathname={item.item.pathname}
                    version={item.item.uploadedAt}
                    mutedColor={mutedColor}
                  />
                }
                trailing={!isTextArtifact(item.item.basename) && <KeepOfflineButton pathname={item.item.pathname} />}
              />
            </View>
          );
        case "file":
          return (
            <LibraryListRow
              title={item.item.basename}
              subtitle={formatLibraryListDate(item.item.uploadedAt)}
              onPress={() => openFile(item.item)}
              onLongPress={() => confirmDelete(item.item)}
              busy={busyPath === item.item.pathname}
              icon={
                <Icon as={FileIcon} className="size-5 text-muted-foreground" />
              }
              trailing={
                busyPath === item.item.pathname ? undefined : (
                  <>
                    {!isTextArtifact(item.item.basename) && <KeepOfflineButton pathname={item.item.pathname} />}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Delete"
                      hitSlop={8}
                      onPress={() => confirmDelete(item.item)}
                      className="p-2"
                    >
                      <Icon
                        as={Trash2Icon}
                        className="size-4 text-muted-foreground"
                      />
                    </Pressable>
                  </>
                )
              }
            />
          );
        default:
          return null;
      }
    },
    [
      busyPath,
      busyQuoteId,
      confirmDelete,
      quoteMenu,
      filter,
      items?.length,
      mutedColor,
      notes?.length,
      offline,
      searchActive,
      showError,
      openFile,
      openImageViewer,
      openNote,
      openQuoteChat,
      quotes?.length,
      scopeFilter,
    ],
  );

  const filterPadClass = scrollable ? "px-5 pb-1 pt-1" : "pb-1 pt-1";

  const list = !pending ? (
    <LegendList
      className={scrollable ? "flex-1" : undefined}
      data={libraryRows}
      scrollEnabled={scrollable}
      keyExtractor={(row, index) => {
        switch (row.type) {
          case "templates":
            return "templates";
          case "empty":
            return "empty";
          case "note":
            return `note:${row.note.id}`;
          case "quote":
            return `quote:${row.quote.id}`;
          case "image":
            return `image:${row.item.pathname}`;
          case "file":
            return `file:${row.item.pathname}`;
          default:
            return `row:${index}`;
        }
      }}
      estimatedItemSize={64}
      recycleItems
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: scrollable ? 20 : 0,
        paddingBottom:
          contentBottom ??
          (scrollable ? hubListContentBottom({ withFab: false }) : 8),
      }}
      contentInsetAdjustmentBehavior={scrollable ? "automatic" : undefined}
      renderItem={renderLibraryRow}
    />
  ) : null;

  const kindTabValue =
    filter === "templates" ? "all" : filter;

  const body = (
    <>
      <View className={filterPadClass}>
        <HorizontalPillSubnav
          className="mb-2"
          tabs={LIBRARY_KIND_TABS}
          value={kindTabValue}
          onChange={(key) => {
            setFilter(key);
            if (key === "quotes") setScopeFilter("all");
          }}
        />
        {filter !== "quotes" ? (
          <View className="mb-2 flex-row gap-2">
            <PillChip
              label={scopeChipLabel}
              accessibilityLabel={`Filter: ${scopeChipLabel}`}
              selected={filter === "templates" || scopeFilter !== "all"}
              onPress={openScopeMenu}
            />
            {scopeFilter === "all" && (filter === "files" || filter === "all") ? <LibraryUpload /> : null}
          </View>
        ) : (
          <View className="mb-2 flex-row">
            <PillChip label="New quote" selected={false} onPress={() => setEditingQuote(null)} />
          </View>
        )}
      </View>

      {!offlineEmpty ? <OfflineBanner compact className={scrollable ? undefined : "px-0"} /> : null}

      {showError ? (
        <RetryBanner
          className={scrollable ? "mx-5 my-3" : "mb-3"}
          message={queryErrorMessage(loadError, "Failed to load library.")}
          onPress={() => {
            void libraryQuery.refetch();
            void quotesQuery.refetch();
            void notesQuery.refetch();
            void projectsQuery.refetch();
            void goalsQuery.refetch();
          }}
        />
      ) : null}

      {offlineEmpty ? (
        <View className={scrollable ? "px-5 pt-2" : "pt-2"}>
          <ErrorState variant="offline" compact />
        </View>
      ) : pending ? (
        <LoadingCenter />
      ) : (
        list
      )}

      {editingQuote !== undefined ? (
        <LibraryQuoteEditor quote={editingQuote} onClose={() => setEditingQuote(undefined)} />
      ) : null}
      {viewerIndex != null ? (
        <LibraryImageViewer
          images={images}
          index={viewerIndex}
          origin={viewerOrigin}
          onClose={closeImageViewer}
          onIndexChange={setViewerIndex}
        />
      ) : null}
    </>
  );

  if (scrollable) {
    return <View className="flex-1">{body}</View>;
  }

  return <View>{body}</View>;
}
