import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Share,
  TextInput,
  View,
} from "react-native";
import { router, useNavigation } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EllipsisIcon, HistoryIcon } from "lucide-react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";
import {
  isEnrichedMarkdownNativeAvailable,
  MarkdownFormatToolbar,
  MarkdownRichEditor,
  type EnrichedMarkdownTextInputInstance,
  type StyleState,
} from "@/components/markdown-rich-editor";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import { WikiChildLinks } from "@/components/wiki/wiki-tree";
import { WikiHistorySheet } from "@/components/wiki/wiki-history-sheet";
import {
  isKeyboardControllerAvailable,
  KeyboardController,
  KeyboardStickyView,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";
import {
  createWikiPage,
  deleteWikiPage,
  fetchWikiBootstrap,
  fetchWikiPage,
  saveWikiPage,
  type WikiPageDto,
  type WikiPageMetaDto,
} from "@/src/wiki-client";

const SAVE_DEBOUNCE_MS = 1500;
const ACCESSORY_BAR_HEIGHT = 48;
const ENRICHED_NATIVE = isEnrichedMarkdownNativeAvailable();
const KEYBOARD_CONTROLLER_NATIVE = isKeyboardControllerAvailable();

/** Wiki page editor with versioned autosave, history, and trash. */
export function WikiEditorScreen({
  pageId,
}: {
  readonly pageId: string;
}) {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const offlineRef = useRef(offline);
  useEffect(() => {
    offlineRef.current = offline;
  }, [offline]);
  const insets = useSafeAreaInsets();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const [title, setTitle] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [styleState, setStyleState] = useState<StyleState | null>(null);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const editorRef = useRef<EnrichedMarkdownTextInputInstance | null>(null);
  const pageRef = useRef<WikiPageDto | null>(null);
  const titleRef = useRef(title);
  const markdownRef = useRef(markdown);
  const versionRef = useRef(1);
  const keyboardHeight = useSharedValue(0);

  const pageQuery = useQuery({
    queryKey: queryKeys.wikiPage(pageId),
    queryFn: () => fetchWikiPage(pageId),
    staleTime: 60_000,
  });

  const treeQuery = useQuery({
    queryKey: queryKeys.wiki,
    queryFn: async () => {
      const bootstrap = await fetchWikiBootstrap();
      return bootstrap.pages;
    },
    staleTime: 30_000,
  });

  const page = pageQuery.data ?? null;
  const pages: readonly WikiPageMetaDto[] = treeQuery.data ?? [];

  useEffect(() => {
    pageRef.current = page;
    if (page) versionRef.current = page.version;
  }, [page]);
  useEffect(() => {
    titleRef.current = title;
  }, [title]);
  useEffect(() => {
    markdownRef.current = markdown;
  }, [markdown]);

  useEffect(() => {
    if (!page || hydratedId === page.id) return;
    setTitle(page.title);
    setMarkdown(page.markdown);
    titleRef.current = page.title;
    markdownRef.current = page.markdown;
    pageRef.current = page;
    versionRef.current = page.version;
    setHydratedId(page.id);
    setError(null);
    setStatus(`v${page.version}`);
  }, [hydratedId, page]);

  useEffect(() => {
    if (pageQuery.error) {
      setError(
        pageQuery.error instanceof Error
          ? pageQuery.error.message
          : "Failed to load page.",
      );
    }
  }, [pageQuery.error]);

  const applyPage = useCallback(
    (row: WikiPageDto) => {
      pageRef.current = row;
      versionRef.current = row.version;
      queryClient.setQueryData(queryKeys.wikiPage(row.id), row);
      queryClient.setQueryData<readonly WikiPageMetaDto[]>(
        queryKeys.wiki,
        (current) => {
          if (!current) return current;
          return current.map((item) =>
            item.id === row.id
              ? {
                  ...item,
                  title: row.title,
                  version: row.version,
                  updatedAt: row.updatedAt,
                }
              : item,
          );
        },
      );
    },
    [queryClient],
  );

  const isPageDirty = useCallback(() => {
    const current = pageRef.current;
    if (!current) return false;
    const sentTitle = titleRef.current.trim() || "Untitled";
    return sentTitle !== current.title || markdownRef.current !== current.markdown;
  }, []);

  const {
    saving,
    scheduleSave,
    flushNow: flushPendingSave,
    cancelPending: cancelPendingSave,
    hasPendingTimer,
  } = useAutosaveDocument({
    documentKey: pageId,
    debounceMs: SAVE_DEBOUNCE_MS,
    isDirty: isPageDirty,
    onSave: async ({ isCurrent }) => {
      const current = pageRef.current;
      if (!current) return true;
      const sentTitle = titleRef.current.trim() || "Untitled";
      const sentMarkdown = markdownRef.current;
      const expectedVersion = versionRef.current;

      const enqueueOfflineSave = () => {
        const optimisticPage: WikiPageDto = {
          ...current,
          title: sentTitle,
          markdown: sentMarkdown,
          updatedAt: new Date().toISOString(),
        };
        applyPage(optimisticPage);
        enqueueMutation({
          kind: "wiki:update",
          id: pageId,
          payload: {
            title: sentTitle,
            markdown: sentMarkdown,
            expectedVersion,
          },
        });
        if (isCurrent()) {
          setError(null);
          setStatus("Saved offline");
        }
      };

      if (offlineRef.current) {
        enqueueOfflineSave();
        return true;
      }

      if (isCurrent()) {
        setError(null);
        setStatus("Saving…");
      }
      try {
        const result = await saveWikiPage(pageId, {
          title: sentTitle,
          markdown: sentMarkdown,
          expectedVersion,
        });
        if (!isCurrent()) return true;

        if (!result.ok) {
          setError("This page changed elsewhere. Reloaded.");
          setTitle(result.page.title);
          setMarkdown(result.page.markdown);
          titleRef.current = result.page.title;
          markdownRef.current = result.page.markdown;
          applyPage(result.page);
          setHydratedId(result.page.id);
          setEditorEpoch((value) => value + 1);
          setStatus(`v${result.page.version}`);
          return false;
        }

        applyPage(result.page);
        if (
          (titleRef.current.trim() || "Untitled") === sentTitle &&
          markdownRef.current === sentMarkdown
        ) {
          setTitle(result.page.title);
          setMarkdown(result.page.markdown);
          titleRef.current = result.page.title;
          markdownRef.current = result.page.markdown;
        }
        setStatus("Saved");
        return true;
      } catch (cause) {
        if (isRetryableMutationError(cause)) {
          enqueueOfflineSave();
          return true;
        }
        if (isCurrent()) {
          setError(
            cause instanceof Error ? cause.message : "Could not save page.",
          );
          setStatus(null);
        }
        return false;
      }
    },
    onUnmountSave: () => {
      const current = pageRef.current;
      if (!current) return;
      const sentTitle = titleRef.current.trim() || "Untitled";
      const sentMarkdown = markdownRef.current;
      const expectedVersion = versionRef.current;
      const optimisticPage: WikiPageDto = {
        ...current,
        title: sentTitle,
        markdown: sentMarkdown,
        updatedAt: new Date().toISOString(),
      };
      if (offlineRef.current) {
        applyPage(optimisticPage);
        enqueueMutation({
          kind: "wiki:update",
          id: pageId,
          payload: {
            title: sentTitle,
            markdown: sentMarkdown,
            expectedVersion,
          },
        });
        return;
      }
      void saveWikiPage(pageId, {
        title: sentTitle,
        markdown: sentMarkdown,
        expectedVersion,
      })
        .then((result) => {
          if (result.ok) {
            queryClient.setQueryData(
              queryKeys.wikiPage(result.page.id),
              result.page,
            );
            void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
          }
        })
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            applyPage(optimisticPage);
            enqueueMutation({
              kind: "wiki:update",
              id: pageId,
              payload: {
                title: sentTitle,
                markdown: sentMarkdown,
                expectedVersion,
              },
            });
          }
        });
    },
  });

  useEffect(() => {
    type BeforeRemoveEvent = {
      preventDefault: () => void;
      data: { action: unknown };
    };
    const nav = navigation as unknown as {
      addListener: (
        type: "beforeRemove",
        listener: (event: BeforeRemoveEvent) => void,
      ) => () => void;
      dispatch: (action: unknown) => void;
    };
    const unsub = nav.addListener("beforeRemove", (event) => {
      const current = pageRef.current;
      if (!current) return;
      const sentTitle = titleRef.current.trim() || "Untitled";
      const sentMarkdown = markdownRef.current;
      const dirty =
        sentTitle !== current.title ||
        sentMarkdown !== current.markdown ||
        hasPendingTimer();
      if (!dirty) return;

      event.preventDefault();
      void flushPendingSave().finally(() => {
        nav.dispatch(event.data.action);
      });
    });
    return unsub;
  }, [flushPendingSave, hasPendingTimer, navigation]);

  const syncKeyboardOpen = useCallback((open: boolean) => {
    setKeyboardOpen(open);
  }, []);

  const applyKeyboardHeight = useCallback(
    (height: number) => {
      keyboardHeight.value = Math.max(0, height);
      syncKeyboardOpen(height > 0);
    },
    [keyboardHeight, syncKeyboardOpen],
  );

  useKeyboardHandler({
    onStart: (event) => {
      "worklet";
      const height = Math.max(0, event.height);
      keyboardHeight.value = height;
      runOnJS(syncKeyboardOpen)(height > 0);
    },
    onMove: (event) => {
      "worklet";
      keyboardHeight.value = Math.max(0, event.height);
    },
    onInteractive: (event) => {
      "worklet";
      keyboardHeight.value = Math.max(0, event.height);
    },
    onEnd: (event) => {
      "worklet";
      const height = Math.max(0, event.height);
      keyboardHeight.value = height;
      runOnJS(syncKeyboardOpen)(height > 0);
    },
  });

  useEffect(() => {
    if (KEYBOARD_CONTROLLER_NATIVE) return;
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const onShow = Keyboard.addListener(showEvent, (event) => {
      applyKeyboardHeight(event.endCoordinates.height);
    });
    const onHide = Keyboard.addListener(hideEvent, () => {
      applyKeyboardHeight(0);
    });
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, [applyKeyboardHeight]);

  const restingPad = Math.max(insets.bottom, 8);
  const showAccessory = keyboardOpen && (titleFocused || bodyFocused);
  const showFormatBar = showAccessory && ENRICHED_NATIVE && bodyFocused;
  const accessoryPad = useSharedValue(0);

  useEffect(() => {
    accessoryPad.value = showAccessory ? ACCESSORY_BAR_HEIGHT : 0;
  }, [accessoryPad, showAccessory]);

  const editorPadStyle = useAnimatedStyle(() => {
    const kb = Math.max(0, keyboardHeight.value - restingPad);
    return {
      paddingBottom: accessoryPad.value + kb,
    };
  }, [restingPad]);

  const accessoryStickyStyle = useAnimatedStyle(() => {
    if (KEYBOARD_CONTROLLER_NATIVE) {
      return { bottom: 0 };
    }
    return { bottom: Math.max(0, keyboardHeight.value) };
  });

  const dismissEditorKeyboard = useCallback(() => {
    dismissKeyboard();
    void KeyboardController.dismiss();
    void flushPendingSave();
  }, [flushPendingSave]);

  const onChangeTitle = useCallback(
    (next: string) => {
      setTitle(next);
      titleRef.current = next;
      scheduleSave();
    },
    [scheduleSave],
  );

  const onChangeMarkdown = useCallback(
    (next: string) => {
      setMarkdown(next);
      markdownRef.current = next;
      scheduleSave();
    },
    [scheduleSave],
  );

  const confirmDelete = useCallback(() => {
    const label = titleRef.current || page?.title || "Page";
    Alert.alert("Move to trash?", label, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Move to trash",
        style: "destructive",
        onPress: () => {
          cancelPendingSave();
          void deleteWikiPage(pageId)
            .then(() => {
              queryClient.removeQueries({
                queryKey: queryKeys.wikiPage(pageId),
              });
              void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
              if (router.canGoBack()) router.back();
              else router.replace("/wiki");
            })
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not move page to trash.",
              );
            });
        },
      },
    ]);
  }, [page?.title, pageId, queryClient]);

  const createChild = useCallback(
    async (parentId: string) => {
      try {
        await flushPendingSave();
        const created = await createWikiPage({
          parentId,
          title: "Untitled",
          markdown: "",
        });
        await queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
        router.push(`/wiki/${created.id}`);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not create subpage.",
        );
      }
    },
    [flushPendingSave, queryClient],
  );

  const openChild = useCallback(
    async (id: string) => {
      await flushPendingSave();
      router.push(`/wiki/${id}`);
    },
    [flushPendingSave],
  );

  const reloadAfterHistory = useCallback(() => {
    void (async () => {
      try {
        const next = await fetchWikiPage(pageId);
        applyPage(next);
        setTitle(next.title);
        setMarkdown(next.markdown);
        titleRef.current = next.title;
        markdownRef.current = next.markdown;
        setHydratedId(next.id);
        setEditorEpoch((value) => value + 1);
        setStatus(`v${next.version}`);
        setError(null);
        void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not reload page after restore.",
        );
      }
    })();
  }, [applyPage, pageId, queryClient]);

  const sharePage = useCallback(() => {
    const shareTitle = titleRef.current.trim() || "Wiki page";
    const body = markdownRef.current.trim();
    const message = body ? `# ${shareTitle}\n\n${body}` : shareTitle;
    void Share.share({ message, title: shareTitle }).catch(() => {});
  }, []);

  const headerActions = useMemo(
    () => [
      {
        label: "History",
        systemImage: "clock.arrow.circlepath" as const,
        icon: HistoryIcon,
        onPress: () => setHistoryOpen(true),
      },
      {
        type: "menu" as const,
        label: "More",
        systemImage: "ellipsis" as const,
        icon: EllipsisIcon,
        onPress: sharePage,
        items: [
          {
            label: "Share",
            systemImage: "square.and.arrow.up" as const,
            onPress: sharePage,
          },
          {
            label: "Move to trash",
            systemImage: "trash" as const,
            destructive: true,
            onPress: confirmDelete,
          },
        ],
      },
    ],
    [confirmDelete, sharePage],
  );

  const statusLabel = error
    ? "Couldn't save"
    : saving
      ? "Saving…"
      : status;

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/wiki");
  }, []);

  if (!page) {
    return (
      <ScreenChrome
        title="Wiki"
        leading="back"
        onBack={goBack}
        contentPaddingTop={0}
      >
        {pageQuery.isError ? (
          <ErrorState
            title="Could not load page"
            message={queryErrorMessage(
              pageQuery.error,
              "Failed to load page.",
            )}
            onRetry={() => void pageQuery.refetch()}
            retrying={pageQuery.isRefetching}
            onBack={goBack}
          />
        ) : (
          <LoadingCenter />
        )}
      </ScreenChrome>
    );
  }

  const loadedPage = page;

  const accessoryBar = showFormatBar ? (
    <MarkdownFormatToolbar
      editorRef={editorRef}
      onDone={dismissEditorKeyboard}
      styleState={styleState}
    />
  ) : (
    <View className="flex-row items-center justify-end border-t border-border/60 bg-card px-3 py-1.5">
      <Pressable
        accessibilityLabel="Done"
        accessibilityRole="button"
        className="min-h-9 items-center justify-center px-2"
        onPress={dismissEditorKeyboard}
      >
        <Text className="text-sm font-semibold text-foreground">Done</Text>
      </Pressable>
    </View>
  );

  return (
    <ScreenChrome
      title=""
      leading="back"
      onBack={goBack}
      contentPaddingTop={0}
      actions={headerActions}
    >
      <View className="flex-1">
        <Animated.View style={[{ flex: 1 }, editorPadStyle]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            <View className="px-5 pt-2">
              {error ? (
                <Text className="mb-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {error}
                </Text>
              ) : null}

              <TextInput
                accessibilityLabel="Title"
                className="text-foreground text-[28px] font-bold leading-9"
                onBlur={() => {
                  setTitleFocused(false);
                  void flushPendingSave();
                }}
                onChangeText={onChangeTitle}
                onFocus={() => setTitleFocused(true)}
                placeholder="Title"
                placeholderTextColor={placeholderColor}
                returnKeyType="next"
                value={title}
              />

              <View className="mt-1 mb-2 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
                {statusLabel ? (
                  <Text
                    variant="caption"
                    tone={error ? "destructive" : "muted"}
                  >
                    {statusLabel}
                  </Text>
                ) : (
                  <Text variant="caption" tone="muted">
                    v{loadedPage.version}
                  </Text>
                )}
              </View>
            </View>

            <MarkdownRichEditor
              key={`${loadedPage.id}:${editorEpoch}`}
              className="min-h-[40vh] px-5"
              defaultValue={loadedPage.markdown}
              editorRef={editorRef}
              onBlur={() => {
                setBodyFocused(false);
                void flushPendingSave();
              }}
              onChangeMarkdown={onChangeMarkdown}
              onChangeState={setStyleState}
              onFocus={() => setBodyFocused(true)}
              placeholder="Write documentation…"
              variant="document"
            />

            <View className="px-5">
              <WikiChildLinks
                pages={pages}
                parentId={loadedPage.id}
                onCreateChild={(parent) => void createChild(parent)}
                onSelect={(id) => void openChild(id)}
              />
            </View>
          </ScrollView>
        </Animated.View>

        {showAccessory ? (
          KEYBOARD_CONTROLLER_NATIVE ? (
            <KeyboardStickyView
              offset={{ closed: 0, opened: 0 }}
              style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
            >
              {accessoryBar}
            </KeyboardStickyView>
          ) : (
            <Animated.View
              style={[
                { position: "absolute", left: 0, right: 0 },
                accessoryStickyStyle,
              ]}
            >
              {accessoryBar}
            </Animated.View>
          )
        ) : null}
      </View>

      <WikiHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        pageId={loadedPage.id}
        onRestored={reloadAfterHistory}
      />
    </ScreenChrome>
  );
}
