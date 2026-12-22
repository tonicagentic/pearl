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
import { EllipsisIcon, HistoryIcon, SparklesIcon } from "@/components/ui/icons";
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
import { PlatformSheet } from "@/components/ui/platform-sheet";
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
import { useActiveChat } from "@/src/chat-context";
import {
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";
import { readWikiPage } from "@/src/offline/workspace";
import { cacheWikiPage, movePage, newPage, parentChoices, setPageTrash } from "@/src/offline/wiki";
import { useWorkspaceId, writeLocal } from "@/src/offline/workspace-cache";
import {
  fetchWikiBootstrap,
  type WikiPageDto,
  type WikiPageMetaDto,
} from "@/src/wiki-client";
import { startWikiInstructionChat } from "@/src/start-wiki-instruction-chat";

const SAVE_DEBOUNCE_MS = 1500;
const ACCESSORY_BAR_HEIGHT = 48;
const ENRICHED_NATIVE = isEnrichedMarkdownNativeAvailable();
const KEYBOARD_CONTROLLER_NATIVE = isKeyboardControllerAvailable();

/** Wiki page editor with versioned autosave, history, and trash. */
export function WikiEditorScreen({
  pageId: routeId,
}: {
  readonly pageId: string;
}) {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { startNewChatWithMessage } = useActiveChat();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const pageId = useWorkspaceId(routeId);
  const insets = useSafeAreaInsets();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [styleState, setStyleState] = useState<StyleState | null>(null);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const editorRef = useRef<EnrichedMarkdownTextInputInstance | null>(null);
  const pageRef = useRef<WikiPageDto | null>(null);
  const titleRef = useRef(title);
  const markdownRef = useRef("");
  const keyboardHeight = useSharedValue(0);

  const pageQuery = useQuery({
    queryKey: queryKeys.wikiPage(pageId),
    enabled: !offline && !isTempId(pageId),
    queryFn: ({ signal }) => readWikiPage(queryClient, pageId, signal),
    staleTime: 60_000,
  });

  const treeQuery = useQuery({
    queryKey: queryKeys.wiki,
    enabled: !offline,
    queryFn: async (source) => {
      const bootstrap = await fetchWikiBootstrap(source);
      return bootstrap.pages;
    },
    staleTime: 30_000,
  });

  const page = typeof pageQuery.data?.markdown === "string" && !pageQuery.data.deletedAt ? pageQuery.data : null;
  const pages: readonly WikiPageMetaDto[] = treeQuery.data ?? [];
  const applyPage = useCallback((row: WikiPageDto) => {
    const prior = pageRef.current;
    if (prior && prior.markdown !== row.markdown) setEditorEpoch((value) => value + 1);
    pageRef.current = row;
    titleRef.current = row.title;
    markdownRef.current = row.markdown;
    setTitle(row.title);
    setError(null);
    setStatus(`v${row.version}`);
  }, []);

  useEffect(() => {
    const prior = pageRef.current;
    if (prior && ((titleRef.current.trim() || "Untitled") !== prior.title ||
      markdownRef.current !== prior.markdown)) return;
    // Synchronize a clean native editor with a remotely refreshed body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (page) applyPage(page);
  }, [applyPage, page]);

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
    hasPendingTimer,
  } = useAutosaveDocument({
    documentKey: routeId,
    debounceMs: SAVE_DEBOUNCE_MS,
    isDirty: isPageDirty,
    onSave: async ({ isCurrent }) => {
      const current = pageRef.current;
      if (!current) return true;
      const sentTitle = titleRef.current.trim() || "Untitled";
      const sentMarkdown = markdownRef.current;
      const row = { ...current, id: pageId, title: sentTitle, markdown: sentMarkdown, updatedAt: new Date().toISOString() };
      try {
        writeLocal(() => {
          enqueueMutation({
            kind: "wiki:update", id: pageId,
            payload: { title: sentTitle, markdown: sentMarkdown, expectedVersion: current.version },
          });
          cacheWikiPage(queryClient, row);
        });
        pageRef.current = row;
        if (isCurrent()) setError(null);
        return true;
      } catch (cause) {
        if (isCurrent()) setError(cause instanceof Error ? cause.message : "Could not save page.");
        return false;
      }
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
      void flushPendingSave().then((saved) => {
        if (saved) nav.dispatch(event.data.action);
      });
    });
    return unsub;
  }, [flushPendingSave, hasPendingTimer, navigation]);

  const syncKeyboardOpen = useCallback((open: boolean) => {
    setKeyboardOpen(open);
  }, []);

  const applyKeyboardHeight = useCallback(
    (height: number) => {
      keyboardHeight.set(Math.max(0, height));
      syncKeyboardOpen(height > 0);
    },
    [keyboardHeight, syncKeyboardOpen],
  );

  useKeyboardHandler({
    onStart: (event) => {
      "worklet";
      const height = Math.max(0, event.height);
      keyboardHeight.set(height);
      runOnJS(syncKeyboardOpen)(height > 0);
    },
    onMove: (event) => {
      "worklet";
      keyboardHeight.set(Math.max(0, event.height));
    },
    onInteractive: (event) => {
      "worklet";
      keyboardHeight.set(Math.max(0, event.height));
    },
    onEnd: (event) => {
      "worklet";
      const height = Math.max(0, event.height);
      keyboardHeight.set(height);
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
    accessoryPad.set(showAccessory ? ACCESSORY_BAR_HEIGHT : 0);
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
          void flushPendingSave().then(async (saved) => {
              if (!saved) return;
              await setPageTrash(queryClient, pageId, false);
              pageRef.current = null;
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
  }, [flushPendingSave, page?.title, pageId, queryClient]);

  const createChild = useCallback(
    async (parentId: string) => {
      try {
        if (!await flushPendingSave()) return;
        const created = await newPage(queryClient, parentId);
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
      if (!await flushPendingSave()) return;
      router.push(`/wiki/${id}`);
    },
    [flushPendingSave],
  );

  const sharePage = useCallback((): void => {
    const shareTitle = titleRef.current.trim() || "Wiki page";
    const body = markdownRef.current.trim();
    const message = body ? `# ${shareTitle}\n\n${body}` : shareTitle;
    void Share.share({ message, title: shareTitle }).catch(() => {});
  }, []);

  const useWithPearl = useCallback((): void => {
    void flushPendingSave().then((saved) => {
      if (!saved) return;
      startWikiInstructionChat({
        pageId,
        title: titleRef.current,
        startNewChatWithMessage,
      });
    });
  }, [
    flushPendingSave,
    pageId,
    startNewChatWithMessage,
  ]);

  const chooseParent = (parentId: string | null) => {
    setMoving(false);
    void movePage(queryClient, pageId, parentId).catch((cause) => {
      setError(queryErrorMessage(cause, "Could not move page."));
    });
  };

  const headerActions = useMemo(
    () => [
      ...(page?.pageKind === "instruction"
        ? [
            {
              label: "Use with Pearl",
              systemImage: "sparkles" as const,
              icon: SparklesIcon,
              onPress: useWithPearl,
            },
          ]
        : []),
      {
        label: "History",
        systemImage: "clock.arrow.circlepath" as const,
        icon: HistoryIcon,
        onPress: (): void => {
          void flushPendingSave().then((ok) => {
            if (ok) setHistoryOpen(true);
          });
        },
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
            label: "Move page",
            systemImage: "folder" as const,
            onPress: (): void => { void flushPendingSave().then((ok) => { if (ok) setMoving(true); }); },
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
    [confirmDelete, flushPendingSave, page?.pageKind, sharePage, useWithPearl],
  );

  const statusLabel = error
    ? "Couldn't save"
    : saving
      ? "Saving…"
      : offline ? "Offline" : pageQuery.isRefetchError ? "Couldn’t refresh" : status;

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
        {offline ? (
          <ErrorState variant="offline" onBack={goBack} message="Reconnect to load this page." />
        ) : pageQuery.isError ? (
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
        className="min-h-11 items-center justify-center px-2"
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
                {loadedPage.pageKind === "instruction" ? (
                  <View className="rounded-full bg-primary/10 px-2 py-0.5">
                    <Text variant="caption" tone="primary" weight="medium">
                      Pearl instruction
                    </Text>
                  </View>
                ) : null}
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
              key={`${routeId}:${editorEpoch}`}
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
              placeholder={
                loadedPage.pageKind === "instruction"
                  ? "Write instructions for Pearl…"
                  : "Write documentation…"
              }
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

      <PlatformSheet open={moving} onClose={() => setMoving(false)} title="Move page" snapPoints={["half", "full"]}>
        <View>
          <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => chooseParent(null)}>
            <Text>Top level</Text>
          </Pressable>
          {moving && parentChoices(pages, pageId).map((row) => (
            <Pressable key={row.id} accessibilityRole="button" className="min-h-11 justify-center"
              onPress={() => chooseParent(row.id)}>
              <Text>{row.title}</Text>
            </Pressable>
          ))}
        </View>
      </PlatformSheet>
      <WikiHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        pageId={loadedPage.id}
        onRestored={applyPage}
      />
    </ScreenChrome>
  );
}
