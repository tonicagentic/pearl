import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Share,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { router, useNavigation } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenIcon,
  CheckIcon,
  EllipsisIcon,
  HistoryIcon,
  SparklesIcon,
} from "@/components/ui/icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import DocumentEditor, { type DocumentEditorRef } from "@/components/notes/document-editor";
import type { DocumentFormat } from "@/components/notes/document-format";
import { DocumentLinkToolbar, DocumentToolbar } from "@/components/notes/document-toolbar";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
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
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

const SAVE_DEBOUNCE_MS = 1500;
/** Fallback until the sticky accessory reports its real height. */
const ACCESSORY_BAR_FALLBACK_HEIGHT = 56;
const NO_PAGES: readonly WikiPageMetaDto[] = [];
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
  const headerHeight = useStableHeaderHeight();
  const foreground = useCSSVariable("--color-foreground") as string;
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [format, setFormat] = useState<DocumentFormat | null>(null);
  const [link, setLink] = useState<{ destination: string | null } | null>(null);
  const [plainMarkdown, setPlainMarkdown] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const editorRef = useRef<DocumentEditorRef>(null);
  const pendingFocus = useRef(false);
  const titleInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const plainBodyRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const pageRef = useRef<WikiPageDto | null>(null);
  const titleRef = useRef(title);
  const markdownRef = useRef("");
  const keyboardHeight = useSharedValue(0);
  const accessoryPad = useSharedValue(0);
  const measuredAccessoryHeightRef = useRef(ACCESSORY_BAR_FALLBACK_HEIGHT);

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
  const pages: readonly WikiPageMetaDto[] = treeQuery.data ?? NO_PAGES;
  const subpages = useMemo(
    () =>
      pages
        .filter((row) => row.parentId === pageId)
        .sort(
          (a, b) =>
            a.sortIndex - b.sortIndex ||
            a.createdAt.localeCompare(b.createdAt),
        )
        .map(({ id, title }) => ({ id, title })),
    [pageId, pages],
  );
  const applyPage = useCallback((row: WikiPageDto) => {
    const prior = pageRef.current;
    if (prior && prior.markdown !== row.markdown) {
      setReady(false);
      setPlainMarkdown(null);
      setEditorEpoch((value) => value + 1);
    }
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

  const applyKeyboardHeight = useCallback(
    (height: number) => {
      keyboardHeight.set(Math.max(0, height));
    },
    [keyboardHeight],
  );

  useKeyboardHandler({
    onStart: (event) => {
      "worklet";
      const height = Math.max(0, event.height);
      keyboardHeight.set(height);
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
    },
  });

  // Expo Go / missing native module: keyboard-controller no-ops — fall back
  // to RN Keyboard events so padding and the Done accessory still work.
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
  const editing = (titleFocused || bodyFocused) && !link;
  const showAccessory = plainMarkdown === null && (bodyFocused || !!link);

  useEffect(() => {
    accessoryPad.set(showAccessory
      ? measuredAccessoryHeightRef.current
      : 0);
  }, [accessoryPad, showAccessory]);

  const onAccessoryLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = Math.ceil(event.nativeEvent.layout.height);
      if (height <= 0) return;
      measuredAccessoryHeightRef.current = height;
      if (showAccessory) {
        accessoryPad.set(height);
      }
    },
    [accessoryPad, showAccessory],
  );

  const editorPadStyle = useAnimatedStyle(() => {
    return {
      paddingBottom: Math.max(restingPad, keyboardHeight.value) + accessoryPad.value,
    };
  }, [restingPad]);

  // Without native KeyboardStickyView, pin the accessory above the keyboard
  // using the same height we track from RN Keyboard events.
  const accessoryStickyStyle = useAnimatedStyle(() => {
    if (KEYBOARD_CONTROLLER_NATIVE) {
      return { bottom: 0 };
    }
    return { bottom: Math.max(restingPad, keyboardHeight.value) };
  });

  const focusBody = useCallback(() => {
    if (plainBodyRef.current) plainBodyRef.current.focus();
    else if (ready && editorRef.current?.command) editorRef.current.command("focus");
    else pendingFocus.current = true;
  }, [ready]);

  const dismissEditorKeyboard = useCallback(() => {
    pendingFocus.current = false;
    titleInputRef.current?.blur();
    editorRef.current?.command?.("blur");
    plainBodyRef.current?.blur();
    dismissKeyboard();
    void KeyboardController.dismiss();
    void flushPendingSave();
  }, [flushPendingSave]);

  const closeLink = (url?: string | null) => {
    setLink(null);
    // Release the native URL input before asking the document for focus.
    requestAnimationFrame(() => {
      if (url === undefined) focusBody();
      else editorRef.current?.command("link", url);
    });
  };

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

  const headerActions = useMemo((): readonly ScreenChromeAction[] => {
    const actions: ScreenChromeAction[] = [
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
    ];
    if (editing) {
      return [...actions, {
        label: "Done",
        systemImage: "checkmark",
        icon: CheckIcon,
        onPress: dismissEditorKeyboard,
        separateBackground: true,
      }];
    }
    return actions;
  }, [
    confirmDelete,
    dismissEditorKeyboard,
    editing,
    flushPendingSave,
    page?.pageKind,
    sharePage,
    useWithPearl,
  ]);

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
        contentPaddingTop={headerHeight}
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
  const placeholder =
    loadedPage.pageKind === "instruction"
      ? "Write instructions for Pearl…"
      : "Write documentation…";

  const accessoryBar = (
    <View onLayout={onAccessoryLayout}>
      {link ? (
        <DocumentLinkToolbar destination={link.destination} onClose={closeLink} />
      ) : (
        <DocumentToolbar
          run={(command) => editorRef.current?.command(command)}
          onDismiss={dismissEditorKeyboard}
          onLink={() => {
            setLink({ destination: format?.link ?? null });
            editorRef.current?.command("blur");
          }}
          format={format}
        />
      )}
    </View>
  );

  return (
    <ScreenChrome
      title=""
      leading="back"
      onBack={goBack}
      contentPaddingTop={headerHeight}
      actions={headerActions}
    >
      <View className="flex-1">
        <Animated.View style={[{ flex: 1 }, editorPadStyle]}>
          <View className="gap-2 px-5 pt-2">
            {error ? (
              <Text className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </Text>
            ) : null}

            <View className="flex-row items-center gap-2">
              <Icon as={BookOpenIcon} className="size-5 text-muted-foreground" />
              <TextInput
                ref={titleInputRef}
                accessibilityLabel="Title"
                submitBehavior="submit"
                className="min-h-10 flex-1 py-0 text-foreground text-[24px] font-semibold"
                onBlur={() => {
                  setTitleFocused(false);
                  void flushPendingSave();
                }}
                onChangeText={onChangeTitle}
                onFocus={() => {
                  setLink(null);
                  setTitleFocused(true);
                }}
                onSubmitEditing={focusBody}
                placeholder="Title"
                placeholderTextColor={placeholderColor}
                returnKeyType="next"
                value={title}
              />
            </View>

            <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
              {loadedPage.pageKind === "instruction" ? (
                <View className="rounded-full bg-primary/10 px-2 py-0.5">
                  <Text variant="caption" tone="primary" weight="medium">
                    Pearl instruction
                  </Text>
                </View>
              ) : null}
              <Text variant="caption" tone={error ? "destructive" : "muted"}>
                {statusLabel ?? `v${loadedPage.version}`}
              </Text>
            </View>
          </View>

          <View className="min-h-0 flex-1" key={`${routeId}:${editorEpoch}`}>
            {plainMarkdown !== null ? (
              <TextInput
                ref={plainBodyRef}
                accessibilityLabel="Page body"
                multiline
                textAlignVertical="top"
                className="flex-1 px-5 py-2 text-base text-foreground"
                defaultValue={plainMarkdown}
                placeholder={placeholder}
                onChangeText={onChangeMarkdown}
                onFocus={() => setBodyFocused(true)}
                onBlur={() => {
                  setBodyFocused(false);
                  void flushPendingSave();
                }}
              />
            ) : (
              <DocumentEditor
                ref={editorRef}
                loadMarkdown={async () => pageRef.current ? markdownRef.current : loadedPage.markdown}
                placeholder={placeholder}
                subpages={subpages}
                onOpenSubpage={openChild}
                onAddSubpage={() => createChild(pageId)}
                foreground={foreground}
                muted={placeholderColor ?? "#898990"}
                onReady={async () => {
                  // Reloading the document discards the old web view's selection.
                  setBodyFocused(false);
                  setFormat(null);
                  setLink(null);
                  setReady(true);
                  if (pendingFocus.current) {
                    pendingFocus.current = false;
                    editorRef.current?.command?.("focus");
                  }
                }}
                onFailure={async () => setPlainMarkdown(markdownRef.current)}
                onFormat={async (next) => setFormat(next)}
                onMarkdown={async (markdown) => onChangeMarkdown(markdown)}
                onEditing={async (focused) => {
                  setBodyFocused(focused);
                  if (focused) setLink(null);
                  else await flushPendingSave();
                }}
                dom={{
                  useExpoDOMWebView: false,
                  style: { flex: 1, backgroundColor: "transparent" },
                  contentInsetAdjustmentBehavior: "never",
                  automaticallyAdjustContentInsets: false,
                  keyboardDisplayRequiresUserAction: false,
                  hideKeyboardAccessoryView: true,
                  allowsLinkPreview: false,
                  onError: () => setPlainMarkdown(markdownRef.current),
                }}
              />
            )}
            {!ready && plainMarkdown === null ? (
              <View pointerEvents="none" className="absolute inset-0 bg-background">
                {loadedPage.markdown ? <LoadingCenter /> : (
                  <Text tone="muted" className="px-5 pt-1.5 text-[17px]">{placeholder}</Text>
                )}
              </View>
            ) : null}
          </View>
          {plainMarkdown !== null && !bodyFocused ? (
            <ScrollView style={{ flexGrow: 0, maxHeight: 220 }} contentContainerClassName="px-5 pb-4">
              <WikiChildLinks
                pages={pages}
                parentId={loadedPage.id}
                onCreateChild={(parent) => void createChild(parent)}
                onSelect={(id) => void openChild(id)}
              />
            </ScrollView>
          ) : null}
        </Animated.View>

        {showAccessory ? (
          KEYBOARD_CONTROLLER_NATIVE ? (
            <KeyboardStickyView
              offset={{ closed: -restingPad, opened: 0 }}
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
