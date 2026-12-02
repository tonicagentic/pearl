import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementRef,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  View,
  useWindowDimensions,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { Image } from "@/components/ui/image";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import {
  BookmarkIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  Trash2Icon,
} from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AgentTemplateList } from "@/components/home/agent-template-browser";
import {
  LibraryImageViewer,
  measureViewerOrigin,
  type ViewerOrigin,
} from "@/components/library/library-image-viewer";
import { usePearlDrawer } from "@/components/navigation/drawer-context";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import {
  artifactAuthHeaders,
  artifactContentUrl,
  deleteArtifact,
  downloadArtifactToCache,
  listArtifacts,
  useArtifactImageUri,
  type ArtifactDto,
  type ProjectArtifactLinkDto,
} from "@/src/artifacts-client";
import { fetchAllGoals } from "@/src/goals-client";
import { usePearlMutedBackground } from "@/src/navigation-theme";
import {
  createNoteRequest,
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
  type QuoteDto,
} from "@/src/quotes-client";
import { setPendingQuoteScroll } from "@/src/pending-quote-scroll";

export type KindFilter =
  | "all"
  | "notes"
  | "files"
  | "images"
  | "quotes"
  | "templates";

const LIBRARY_KIND_TABS: readonly PillSubnavTab<KindFilter>[] = [
  { key: "all", label: "All" },
  { key: "notes", label: "Notes" },
  { key: "files", label: "Files" },
  { key: "images", label: "Images" },
  { key: "quotes", label: "Quotes" },
  { key: "templates", label: "Templates" },
];

type ScopeFilter =
  | "all"
  | "unlinked"
  | { readonly projectId: string }
  | { readonly goalId: string };

const LIBRARY_STALE_MS = 60_000;

export function parseKindParam(raw: string | string[] | undefined): KindFilter {
  const value = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : "";
  if (
    value === "notes" ||
    value === "files" ||
    value === "images" ||
    value === "quotes" ||
    value === "templates"
  ) {
    return value;
  }
  return "all";
}

export type LibraryCreateNoteBind = {
  readonly createNote: () => void;
  readonly creatingNote: boolean;
};

/**
 * Shared Library hub body (filters, scope chips, notes/files/images/quotes list).
 * Used by the drawer Library screen and the home overview carousel.
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function LibraryHubBody({
  scrollable = false,
  searchActive = false,
  searchQuery = "",
  initialKind = "all",
  onCreateNoteBind,
  contentBottom,
}: {
  readonly scrollable?: boolean;
  readonly searchActive?: boolean;
  readonly searchQuery?: string;
  readonly initialKind?: KindFilter;
  readonly onCreateNoteBind?: (bind: LibraryCreateNoteBind) => void;
  readonly contentBottom?: number;
} = {}) {
  const queryClient = useQueryClient();
  const { onSelectChatFromDrawer } = usePearlDrawer();
  const { offline } = useNetworkStatus();
  const [filter, setFilter] = useState<KindFilter>(initialKind);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [busyQuoteId, setBusyQuoteId] = useState<string | null>(null);
  const [creatingNote, setCreatingNote] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [viewerOrigin, setViewerOrigin] = useState<ViewerOrigin | null>(null);
  const tileRefs = useRef(new Map<string, ElementRef<typeof View> | null>());
  const { width } = useWindowDimensions();
  const mutedColor = usePearlMutedBackground();

  const matchesSearch = useCallback(
    (...parts: readonly (string | null | undefined)[]) => {
      if (!searchActive) return true;
      const needle = searchQuery.trim().toLowerCase();
      if (!needle) return true;
      return parts.some((part) =>
        (part ?? "").toLowerCase().includes(needle),
      );
    },
    [searchActive, searchQuery],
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
  const projectLinks = libraryQuery.data?.projectLinks ?? [];
  const loadError =
    libraryQuery.error ??
    quotesQuery.error ??
    notesQuery.error ??
    projectsQuery.error ??
    goalsQuery.error;
  const showError = showQueryErrorBanner(offline, loadError);
  const pending =
    (items === null && libraryQuery.isPending) ||
    (quotes === null && quotesQuery.isPending) ||
    (notes === null && notesQuery.isPending);

  const deleteMutation = useMutation({
    mutationFn: deleteArtifact,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.library });
    },
  });

  const deleteQuoteMutation = useMutation({
    mutationFn: deleteQuote,
    onSuccess: () => {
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
    });
  }, [
    items,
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
    return rows.filter((quote) => matchesSearch(quote.text, quote.chatTitle));
  }, [quotes, filter, scopeFilter, matchesSearch]);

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
    if (isEditableCanvasPath(item.basename)) {
      router.push({
        pathname: "/library/file",
        params: { pathname: item.pathname },
      });
      return;
    }
    void (async () => {
      setBusyPath(item.pathname);
      try {
        const file = await downloadArtifactToCache(item);
        if (Platform.OS === "ios") {
          await Share.share({ url: file.uri, title: item.basename });
          return;
        }
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { dialogTitle: item.basename });
          return;
        }
        await Share.share({ message: item.basename, title: item.basename });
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

  const openNote = useCallback((note: NoteSummaryDto) => {
    router.push({
      pathname: "/notes/[id]",
      params: {
        id: note.id,
        returnTo: "/library",
      },
    });
  }, []);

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
    void createNoteRequest({
      ...(projectId ? { projectId } : {}),
      ...(goalId ? { goalId } : {}),
    })
      .then((created) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        router.push({
          pathname: "/notes/[id]",
          params: {
            id: created.id,
            returnTo: "/library",
          },
        });
      })
      .catch((cause) => {
        Alert.alert(
          "Could not create note",
          cause instanceof Error ? cause.message : "Try again.",
        );
      })
      .finally(() => setCreatingNote(false));
  }, [creatingNote, queryClient, scopeFilter]);

  useEffect(() => {
    onCreateNoteBind?.({ createNote, creatingNote });
  }, [onCreateNoteBind, createNote, creatingNote]);

  const openImageViewer = useCallback(
    async (item: ArtifactDto, index: number) => {
      const node = tileRefs.current.get(item.pathname);
      const origin = await measureViewerOrigin(
        node && typeof node.measureInWindow === "function" ? node : null,
      );
      setViewerOrigin(origin);
      setViewerIndex(index);
    },
    [],
  );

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

  const gap = 10;
  const pad = 20;
  const cols = width >= 700 ? 3 : 2;
  const tile = (width - pad * 2 - gap * (cols - 1)) / cols;

  const empty =
    scopedNotes.length === 0 &&
    visible.length === 0 &&
    visibleQuotes.length === 0 &&
    !showTemplates;

  type LibraryRow =
    | { readonly type: "templates" }
    | { readonly type: "empty" }
    | { readonly type: "notes-header"; readonly count: number }
    | {
        readonly type: "note";
        readonly note: NoteSummaryDto;
        readonly index: number;
        readonly total: number;
      }
    | { readonly type: "quotes-header"; readonly count: number }
    | { readonly type: "quote"; readonly quote: QuoteDto }
    | { readonly type: "images-header"; readonly count: number }
    | {
        readonly type: "image-row";
        readonly items: readonly ArtifactDto[];
        readonly startIndex: number;
      }
    | { readonly type: "files-header"; readonly count: number }
    | {
        readonly type: "file";
        readonly item: ArtifactDto;
        readonly index: number;
        readonly total: number;
      };

  const libraryRows = useMemo((): readonly LibraryRow[] => {
    if (pending) return [];
    const rows: LibraryRow[] = [];
    if (showTemplates) {
      rows.push({ type: "templates" });
    }
    if (empty) {
      rows.push({ type: "empty" });
      return rows;
    }
    if (scopedNotes.length > 0) {
      if (filter === "all") {
        rows.push({ type: "notes-header", count: scopedNotes.length });
      }
      scopedNotes.forEach((note, index) => {
        rows.push({
          type: "note",
          note,
          index,
          total: scopedNotes.length,
        });
      });
    }
    if (visibleQuotes.length > 0) {
      if (filter === "all") {
        rows.push({ type: "quotes-header", count: visibleQuotes.length });
      }
      for (const quote of visibleQuotes) {
        rows.push({ type: "quote", quote });
      }
    }
    if (images.length > 0) {
      if (filter === "all") {
        rows.push({ type: "images-header", count: images.length });
      }
      for (let i = 0; i < images.length; i += cols) {
        rows.push({
          type: "image-row",
          items: images.slice(i, i + cols),
          startIndex: i,
        });
      }
    }
    if (files.length > 0) {
      if (filter === "all") {
        rows.push({ type: "files-header", count: files.length });
      }
      files.forEach((item, index) => {
        rows.push({
          type: "file",
          item,
          index,
          total: files.length,
        });
      });
    }
    return rows;
  }, [
    cols,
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
          return (
            <Text variant="body" tone="muted" className="py-8 text-center">
              {libraryEmptyCopy({
                hasItems: (items?.length ?? 0) > 0,
                hasQuotes: (quotes?.length ?? 0) > 0,
                hasNotes: (notes?.length ?? 0) > 0,
                filter,
                scopeFilter,
              })}
            </Text>
          );
        case "notes-header":
          return (
            <SectionLabel className="mb-2.5">
              Notes · {item.count}
            </SectionLabel>
          );
        case "note":
          return (
            <View
              className={`overflow-hidden bg-muted/35 ${
                item.index === 0 ? "rounded-t-2xl" : ""
              } ${item.index === item.total - 1 ? "mb-6 rounded-b-2xl" : ""}`}
            >
              {item.index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.note.title}
                className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:opacity-80"
                onPress={() => openNote(item.note)}
              >
                <View className="size-8 items-center justify-center rounded-lg bg-muted">
                  <Icon
                    as={FileTextIcon}
                    className="size-4 text-muted-foreground"
                  />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="label" numberOfLines={1}>
                    {item.note.title}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {item.note.preview?.trim()
                      ? item.note.preview
                      : "Untitled"}
                    {" · "}
                    {formatNoteUpdatedAt(item.note.updatedAt)}
                    {item.note.projectName
                      ? ` · ${item.note.projectName}`
                      : ""}
                  </Text>
                </View>
              </Pressable>
            </View>
          );
        case "quotes-header":
          return (
            <SectionLabel className="mb-2.5">
              Quotes · {item.count}
            </SectionLabel>
          );
        case "quote":
          return (
            <View className="mb-2 overflow-hidden rounded-2xl bg-muted/35 px-4 py-3">
              <View className="mb-2 flex-row items-start gap-2">
                <View className="mt-0.5 size-7 items-center justify-center rounded-lg bg-muted">
                  <Icon
                    as={BookmarkIcon}
                    className="size-3.5 text-muted-foreground"
                  />
                </View>
                <Text
                  variant="label"
                  className="min-w-0 flex-1"
                  style={{ lineHeight: 22 }}
                >
                  {item.quote.text}
                </Text>
              </View>
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="caption" tone="muted" className="flex-1">
                  {formatSynced(item.quote.createdAt)}
                  {item.quote.chatTitle ? ` · ${item.quote.chatTitle}` : ""}
                </Text>
                <View className="flex-row items-center gap-2">
                  {item.quote.chatId ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Open chat"
                      hitSlop={8}
                      onPress={() => openQuoteChat(item.quote)}
                      className="rounded-md border border-border px-2 py-1"
                    >
                      <Text variant="caption" weight="medium">
                        Open chat
                      </Text>
                    </Pressable>
                  ) : null}
                  {busyQuoteId === item.quote.id ? (
                    <ActivityIndicator />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Delete quote"
                      hitSlop={8}
                      onPress={() => confirmDeleteQuote(item.quote)}
                      className="p-1"
                    >
                      <Icon
                        as={Trash2Icon}
                        className="size-4 text-muted-foreground"
                      />
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          );
        case "images-header":
          return (
            <SectionLabel className="mb-2.5">
              Images · {item.count}
            </SectionLabel>
          );
        case "image-row":
          return (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap,
                marginBottom:
                  item.startIndex + item.items.length >= images.length
                    ? 24
                    : gap,
              }}
            >
              {item.items.map((image, offset) => {
                const index = item.startIndex + offset;
                return (
                  <LibraryImageTile
                    key={image.pathname}
                    item={image}
                    tile={tile}
                    mutedColor={mutedColor}
                    onOpen={() => void openImageViewer(image, index)}
                    onDelete={() => confirmDelete(image)}
                    onRef={(node) => {
                      tileRefs.current.set(image.pathname, node);
                    }}
                  />
                );
              })}
            </View>
          );
        case "files-header":
          return (
            <SectionLabel className="mb-2.5">
              Files · {item.count}
            </SectionLabel>
          );
        case "file":
          return (
            <View
              className={`overflow-hidden bg-muted/35 ${
                item.index === 0 ? "rounded-t-2xl" : ""
              } ${item.index === item.total - 1 ? "mb-4 rounded-b-2xl" : ""}`}
            >
              {item.index > 0 ? (
                <View className="mx-4 h-px bg-border" />
              ) : null}
              <View className="min-h-12 flex-row items-center gap-1 px-2 py-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.item.basename}
                  className="min-h-12 min-w-0 flex-1 flex-row items-center gap-3 px-2 py-2 active:opacity-80"
                  onPress={() => openFile(item.item)}
                  disabled={busyPath === item.item.pathname}
                >
                  <View className="size-8 items-center justify-center rounded-lg bg-muted">
                    <Icon
                      as={item.item.kind === "image" ? ImageIcon : FileIcon}
                      className="size-4 text-muted-foreground"
                    />
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text variant="label" numberOfLines={1}>
                      {item.item.basename}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatSize(item.item.size)} ·{" "}
                      {formatSynced(item.item.uploadedAt)}
                    </Text>
                  </View>
                </Pressable>
                {busyPath === item.item.pathname ? (
                  <ActivityIndicator style={{ marginRight: 8 }} />
                ) : (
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
                )}
              </View>
            </View>
          );
        default:
          return null;
      }
    },
    [
      busyPath,
      busyQuoteId,
      confirmDelete,
      confirmDeleteQuote,
      filter,
      gap,
      images.length,
      items?.length,
      mutedColor,
      notes?.length,
      openFile,
      openImageViewer,
      openNote,
      openQuoteChat,
      quotes?.length,
      scopeFilter,
      tile,
    ],
  );

  const filterPadClass = scrollable ? "px-5 pb-1 pt-1" : "pb-1 pt-1";
  const scopePadClass = scrollable ? "px-5" : "";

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
          case "notes-header":
            return "notes-header";
          case "note":
            return `note:${row.note.id}`;
          case "quotes-header":
            return "quotes-header";
          case "quote":
            return `quote:${row.quote.id}`;
          case "images-header":
            return "images-header";
          case "image-row":
            return `image-row:${row.startIndex}`;
          case "files-header":
            return "files-header";
          case "file":
            return `file:${row.item.pathname}`;
          default:
            return `row:${index}`;
        }
      }}
      estimatedItemSize={72}
      recycleItems
      contentContainerStyle={{
        paddingHorizontal: scrollable ? 20 : 0,
        paddingBottom:
          contentBottom ??
          (scrollable
            ? hubListContentBottom({ withFab: false })
            : 8),
      }}
      contentInsetAdjustmentBehavior={scrollable ? "automatic" : undefined}
      renderItem={renderLibraryRow}
    />
  ) : null;

  const body = (
    <>
      <View className={filterPadClass}>
        <HorizontalPillSubnav
          className="mb-0"
          tabs={LIBRARY_KIND_TABS}
          value={filter}
          onChange={setFilter}
        />
      </View>

      {filter !== "quotes" && filter !== "templates" ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="max-h-11 grow-0"
          contentContainerClassName={`gap-1.5 pb-3 ${scopePadClass}`}
        >
          <FilterChip
            label="All"
            selected={scopeFilter === "all"}
            onPress={() => setScopeFilter("all")}
          />
          <FilterChip
            label="Unlinked"
            selected={scopeFilter === "unlinked"}
            onPress={() => setScopeFilter("unlinked")}
          />
          {projectOptions.map((project) => (
            <FilterChip
              key={`project:${project.projectId}`}
              label={project.projectName}
              selected={
                typeof scopeFilter === "object" &&
                "projectId" in scopeFilter &&
                scopeFilter.projectId === project.projectId
              }
              onPress={() => setScopeFilter({ projectId: project.projectId })}
            />
          ))}
          {goalOptions.map((goal) => (
            <FilterChip
              key={`goal:${goal.goalId}`}
              label={goal.title}
              selected={
                typeof scopeFilter === "object" &&
                "goalId" in scopeFilter &&
                scopeFilter.goalId === goal.goalId
              }
              onPress={() => setScopeFilter({ goalId: goal.goalId })}
            />
          ))}
        </ScrollView>
      ) : null}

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

      {pending ? (
        <View
          className={
            scrollable
              ? "flex-1 items-center justify-center"
              : "items-center py-6"
          }
        >
          <ActivityIndicator />
        </View>
      ) : (
        list
      )}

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

function LibraryImageTile({
  item,
  tile,
  mutedColor,
  onOpen,
  onDelete,
  onRef,
}: {
  readonly item: ArtifactDto;
  readonly tile: number;
  readonly mutedColor: string;
  readonly onOpen: () => void;
  readonly onDelete: () => void;
  onRef: (node: ElementRef<typeof View> | null) => void;
}) {
  const uri = useArtifactImageUri(item.pathname);
  return (
    <View
      ref={onRef}
      style={{
        width: tile,
        borderRadius: 12,
        overflow: "hidden",
        backgroundColor: mutedColor,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.basename}
        onPress={onOpen}
        onLongPress={onDelete}
      >
        <Image
          source={
            uri.startsWith("file:")
              ? { uri }
              : {
                  uri: artifactContentUrl(item.pathname),
                  headers: artifactAuthHeaders(),
                }
          }
          style={{ width: tile, height: tile }}
          contentFit="cover"
        />
        <View className="px-2 py-1.5">
          <Text variant="caption" numberOfLines={1}>
            {item.basename}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

function FilterChip({
  label,
  selected,
  onPress,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        selected
          ? "rounded-full border border-border/50 bg-muted px-3 py-1.5"
          : "rounded-full border border-transparent px-3 py-1.5"
      }
    >
      <Text
        variant="secondary"
        weight="medium"
        tone={selected ? "default" : "muted"}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSynced(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

/** Date + time so same-day notes stay distinguishable in the list. */
function formatNoteUpdatedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function libraryEmptyCopy(input: {
  readonly hasItems: boolean;
  readonly hasQuotes: boolean;
  readonly hasNotes: boolean;
  readonly filter: KindFilter;
  readonly scopeFilter: ScopeFilter;
}): string {
  const hasAnything = input.hasItems || input.hasQuotes || input.hasNotes;
  if (!hasAnything) {
    return "Nothing in your library yet. Notes you write, files Pearl saves, and quotes from chat all show up here.";
  }
  if (input.filter === "quotes") {
    return "No quotes yet. Bookmark text from a chat to save it here.";
  }
  if (input.scopeFilter !== "all") {
    if (input.hasQuotes) {
      return "No matches in this scope. Quotes aren’t filtered by project — choose All to see them.";
    }
    return "No matches in this scope.";
  }
  return "No matches.";
}