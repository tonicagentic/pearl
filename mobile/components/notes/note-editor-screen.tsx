import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  Share,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckIcon,
  EllipsisIcon,
  FileTextIcon,
  ShareIcon,
} from "@/components/ui/icons";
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
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import {
  isKeyboardControllerAvailable,
  KeyboardController,
  KeyboardStickyView,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import { useNetworkStatus } from "@/src/network-status";
import {
  deleteNoteRequest,
  fetchNote,
  updateNoteRequest,
  type NoteDto,
  type NoteSummaryDto,
} from "@/src/notes-client";
import {
  defaultNoteTitle,
  notePreviewFromMarkdown,
} from "@/src/note-title";
import {
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

const SAVE_DEBOUNCE_MS = 800;
/** Fallback until the sticky accessory reports its real height. */
const ACCESSORY_BAR_FALLBACK_HEIGHT = 48;
const ENRICHED_NATIVE = isEnrichedMarkdownNativeAvailable();
const KEYBOARD_CONTROLLER_NATIVE = isKeyboardControllerAvailable();

function formatNoteDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/** Canonical note editor — loads by noteId via GET /api/notes/[id]. */
export function NoteEditorScreen({
  noteId,
}: {
  readonly noteId: string;
}) {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ returnTo?: string | string[] }>();
  const returnToRaw = params.returnTo;
  const returnTo =
    typeof returnToRaw === "string"
      ? returnToRaw
      : Array.isArray(returnToRaw)
        ? returnToRaw[0]
        : undefined;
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

  const cachedSummary = useMemo(
    () =>
      queryClient
        .getQueryData<readonly NoteSummaryDto[]>(queryKeys.notes)
        ?.find((item) => item.id === noteId) ?? null,
    [noteId, queryClient],
  );

  const [title, setTitle] = useState(() => cachedSummary?.title ?? "");
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [styleState, setStyleState] = useState<StyleState | null>(null);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  const editorRef = useRef<EnrichedMarkdownTextInputInstance | null>(null);
  const plainBodyRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const noteRef = useRef<NoteDto | null>(null);
  const titleRef = useRef(title);
  const markdownRef = useRef(markdown);
  const keyboardHeight = useSharedValue(0);
  const accessoryPad = useSharedValue(0);
  const measuredAccessoryHeightRef = useRef(ACCESSORY_BAR_FALLBACK_HEIGHT);

  const noteQuery = useQuery({
    queryKey: queryKeys.note(noteId),
    queryFn: () => fetchNote(noteId),
    staleTime: 60_000,
    placeholderData: () => {
      const summary = queryClient
        .getQueryData<readonly NoteSummaryDto[]>(queryKeys.notes)
        ?.find((item) => item.id === noteId);
      if (!summary) return undefined;
      return {
        id: summary.id,
        projectId: summary.projectId,
        projectName: summary.projectName,
        goalId: summary.goalId,
        title: summary.title,
        markdown: "",
        createdAt: summary.updatedAt,
        updatedAt: summary.updatedAt,
      } satisfies NoteDto;
    },
  });

  const note = noteQuery.data ?? null;
  const isPlaceholder = noteQuery.isPlaceholderData;

  useEffect(() => {
    noteRef.current = isPlaceholder ? null : note;
  }, [isPlaceholder, note]);
  useEffect(() => {
    titleRef.current = title;
  }, [title]);
  useEffect(() => {
    markdownRef.current = markdown;
  }, [markdown]);

  useEffect(() => {
    if (!note) return;
    if (isPlaceholder) {
      if (hydratedId !== note.id && !titleRef.current) {
        setTitle(note.title);
        titleRef.current = note.title;
      }
      return;
    }
    if (hydratedId === note.id) return;
    setTitle(note.title);
    setMarkdown(note.markdown);
    titleRef.current = note.title;
    markdownRef.current = note.markdown;
    noteRef.current = note;
    setHydratedId(note.id);
    setError(null);
  }, [hydratedId, isPlaceholder, note]);

  const patchNoteCaches = useCallback(
    (row: NoteDto) => {
      queryClient.setQueryData(queryKeys.note(row.id), row);
      queryClient.setQueryData<readonly NoteSummaryDto[]>(
        queryKeys.notes,
        (current) => {
          if (!current) return current;
          const summary: NoteSummaryDto = {
            id: row.id,
            projectId: row.projectId,
            projectName: row.projectName,
            goalId: row.goalId,
            title: row.title,
            preview: notePreviewFromMarkdown(row.markdown),
            updatedAt: row.updatedAt,
          };
          const without = current.filter((item) => item.id !== row.id);
          return [summary, ...without];
        },
      );
    },
    [queryClient],
  );

  const isNoteDirty = useCallback(() => {
    const current = noteRef.current;
    if (!current) return false;
    const sentTitle =
      titleRef.current.trim() ||
      noteRef.current?.title ||
      defaultNoteTitle();
    return sentTitle !== current.title || markdownRef.current !== current.markdown;
  }, []);

  const {
    saving,
    scheduleSave,
    flushNow: flushPendingSave,
    cancelPending: cancelPendingSave,
    hasPendingTimer,
  } = useAutosaveDocument({
    documentKey: noteId,
    debounceMs: SAVE_DEBOUNCE_MS,
    isDirty: isNoteDirty,
    onSave: async ({ isCurrent }) => {
      const current = noteRef.current;
      if (!current) return true;
      const sentTitle =
        titleRef.current.trim() ||
        noteRef.current?.title ||
        defaultNoteTitle();
      const sentMarkdown = markdownRef.current;
      const optimisticRow: NoteDto = {
        ...current,
        title: sentTitle,
        markdown: sentMarkdown,
        updatedAt: new Date().toISOString(),
      };
      noteRef.current = optimisticRow;
      patchNoteCaches(optimisticRow);

      if (isCurrent()) setError(null);

      if (offlineRef.current) {
        enqueueMutation({
          kind: "note:update",
          id: noteId,
          payload: { title: sentTitle, markdown: sentMarkdown },
        });
        return true;
      }

      try {
        const row = await updateNoteRequest(noteId, {
          title: sentTitle,
          markdown: sentMarkdown,
        });
        if (isCurrent()) {
          noteRef.current = row;
          if (
            (titleRef.current.trim() ||
              noteRef.current?.title ||
              defaultNoteTitle()) === sentTitle &&
            markdownRef.current === sentMarkdown
          ) {
            setTitle(row.title);
            setMarkdown(row.markdown);
            titleRef.current = row.title;
            markdownRef.current = row.markdown;
          }
          patchNoteCaches(row);
        }
        return true;
      } catch (cause) {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({
            kind: "note:update",
            id: noteId,
            payload: { title: sentTitle, markdown: sentMarkdown },
          });
          return true;
        }
        if (isCurrent()) {
          noteRef.current = current;
          patchNoteCaches(current);
          setError(
            cause instanceof Error ? cause.message : "Could not save document.",
          );
        }
        return false;
      }
    },
    onUnmountSave: () => {
      const current = noteRef.current;
      if (!current) return;
      const sentTitle =
        titleRef.current.trim() ||
        noteRef.current?.title ||
        defaultNoteTitle();
      const sentMarkdown = markdownRef.current;
      const optimisticRow: NoteDto = {
        ...current,
        title: sentTitle,
        markdown: sentMarkdown,
        updatedAt: new Date().toISOString(),
      };
      patchNoteCaches(optimisticRow);
      if (offlineRef.current) {
        enqueueMutation({
          kind: "note:update",
          id: noteId,
          payload: { title: sentTitle, markdown: sentMarkdown },
        });
        return;
      }
      void updateNoteRequest(noteId, {
        title: sentTitle,
        markdown: sentMarkdown,
      })
        .then((row) => {
          queryClient.setQueryData(queryKeys.note(row.id), row);
          void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        })
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            enqueueMutation({
              kind: "note:update",
              id: noteId,
              payload: { title: sentTitle, markdown: sentMarkdown },
            });
          }
        });
    },
  });

  // Flush before stack pop / swipe-back so the list sees the latest title.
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
      const current = noteRef.current;
      if (!current) return;
      const sentTitle =
        titleRef.current.trim() ||
        noteRef.current?.title ||
        defaultNoteTitle();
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
  const showAccessory =
    keyboardOpen && (titleFocused || bodyFocused);
  const showFormatBar =
    showAccessory && ENRICHED_NATIVE && bodyFocused;

  useEffect(() => {
    accessoryPad.value = showAccessory
      ? measuredAccessoryHeightRef.current
      : 0;
  }, [accessoryPad, showAccessory, showFormatBar]);

  const onAccessoryLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = Math.ceil(event.nativeEvent.layout.height);
      if (height <= 0) return;
      measuredAccessoryHeightRef.current = height;
      if (showAccessory) {
        accessoryPad.value = height;
      }
    },
    [accessoryPad, showAccessory],
  );

  const editorPadStyle = useAnimatedStyle(() => {
    const kb = Math.max(0, keyboardHeight.value - restingPad);
    return {
      paddingBottom: accessoryPad.value + kb,
    };
  }, [restingPad]);

  // Without native KeyboardStickyView, pin the accessory above the keyboard
  // using the same height we track from RN Keyboard events.
  const accessoryStickyStyle = useAnimatedStyle(() => {
    if (KEYBOARD_CONTROLLER_NATIVE) {
      return { bottom: 0 };
    }
    return { bottom: Math.max(0, keyboardHeight.value) };
  });

  const focusBody = useCallback(() => {
    if (ENRICHED_NATIVE) {
      editorRef.current?.focus();
      return;
    }
    plainBodyRef.current?.focus();
  }, []);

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
    Alert.alert(
      "Delete document?",
      titleRef.current || note?.title || "Document",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            cancelPendingSave();
            void deleteNoteRequest(noteId)
              .then(() => {
                queryClient.removeQueries({ queryKey: queryKeys.note(noteId) });
                queryClient.setQueryData<readonly NoteSummaryDto[]>(
                  queryKeys.notes,
                  (current) =>
                    current
                      ? current.filter((item) => item.id !== noteId)
                      : current,
                );
                if (router.canGoBack()) router.back();
                else router.replace("/library?kind=notes");
              })
              .catch((cause) => {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not delete document.",
                );
              });
          },
        },
      ],
    );
  }, [noteId, queryClient]);

  const shareNote = useCallback(() => {
    const shareTitle =
      titleRef.current.trim() || note?.title || "Document";
    const body = markdownRef.current.trim();
    const message = body ? `${shareTitle}\n\n${body}` : shareTitle;
    void Share.share({ message, title: shareTitle }).catch(() => {});
  }, []);

  const headerActions = useMemo((): readonly ScreenChromeAction[] => {
    const actions: ScreenChromeAction[] = [
      {
        label: "Share",
        systemImage: "square.and.arrow.up",
        icon: ShareIcon,
        onPress: shareNote,
      },
      {
        type: "menu",
        label: "More",
        systemImage: "ellipsis",
        icon: EllipsisIcon,
        onPress: confirmDelete,
        items: [
          {
            label: "Delete",
            systemImage: "trash",
            destructive: true,
            onPress: confirmDelete,
          },
        ],
      },
    ];
    if (keyboardOpen && (titleFocused || bodyFocused)) {
      actions.push({
        label: "Done",
        systemImage: "checkmark",
        icon: CheckIcon,
        onPress: dismissEditorKeyboard,
        separateBackground: true,
      });
    }
    return actions;
  }, [
    bodyFocused,
    confirmDelete,
    dismissEditorKeyboard,
    keyboardOpen,
    shareNote,
    titleFocused,
  ]);

  const dateLabel = note ? formatNoteDate(note.updatedAt) : null;
  const statusLabel = error
    ? "Couldn't save"
    : saving
      ? "Saving…"
      : offline ? "Offline" : noteQuery.isRefetchError ? "Couldn’t refresh" : null;

  const goBack = useCallback(() => {
    if (returnTo?.startsWith("/")) {
      router.navigate(returnTo);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/library?kind=notes");
  }, [returnTo]);

  if (!note || (offline && isPlaceholder)) {
    return (
      <ScreenChrome
        title="Document"
        leading="back"
        onBack={goBack}
        contentPaddingTop={0}
      >
        {offline ? (
          <ErrorState variant="offline" onBack={goBack} message="Reconnect to load this document." />
        ) : noteQuery.isError ? (
          <ErrorState
            title="Could not load document"
            message={queryErrorMessage(
              noteQuery.error,
              "Failed to load document.",
            )}
            onRetry={() => void noteQuery.refetch()}
            retrying={noteQuery.isRefetching}
            onBack={goBack}
          />
        ) : (
          <LoadingCenter />
        )}
      </ScreenChrome>
    );
  }

  const loadedNote = note;

  const accessoryBar = (
    <View onLayout={onAccessoryLayout}>
      {showFormatBar ? (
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
      )}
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
          <View className="gap-3 px-5 pt-3">
            {error ? (
              <Text className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </Text>
            ) : null}

            <View className="gap-1.5 border-b border-border/40 pb-3">
              <View className="flex-row items-start gap-2.5">
                <Icon
                  as={FileTextIcon}
                  className="mt-1.5 size-6 text-muted-foreground"
                />
                <TextInput
                  accessibilityLabel="Document title"
                  editable={!isPlaceholder}
                  blurOnSubmit={false}
                  className="min-h-10 flex-1 text-foreground text-[28px] font-bold leading-9"
                  onBlur={() => {
                    setTitleFocused(false);
                    void flushPendingSave();
                  }}
                  onChangeText={onChangeTitle}
                  onFocus={() => setTitleFocused(true)}
                  onSubmitEditing={focusBody}
                  placeholder="New document"
                  placeholderTextColor={placeholderColor}
                  returnKeyType="next"
                  value={title}
                />
              </View>
              {dateLabel || loadedNote.projectName || statusLabel ? (
                <View
                  className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5"
                  style={{ marginLeft: 34 }}
                >
                  {dateLabel ? (
                    <Text variant="caption" tone="muted">
                      {dateLabel}
                    </Text>
                  ) : null}
                  {loadedNote.projectName ? (
                    <Text variant="caption" tone="muted">
                      · {loadedNote.projectName}
                    </Text>
                  ) : null}
                  {statusLabel ? (
                    <Text
                      variant="caption"
                      tone={error ? "destructive" : "muted"}
                    >
                      · {statusLabel}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>

          {isPlaceholder ? (
            <LoadingCenter />
          ) : (
            <Pressable
              accessibilityLabel="Document body"
              className="min-h-0 flex-1"
              onPress={focusBody}
            >
              <MarkdownRichEditor
                key={`${loadedNote.id}:${hydratedId ?? "init"}`}
                className="flex-1"
                defaultValue={loadedNote.markdown}
                editorRef={editorRef}
                plainInputRef={plainBodyRef}
                onBlur={() => {
                  setBodyFocused(false);
                  void flushPendingSave();
                }}
                onChangeMarkdown={onChangeMarkdown}
                onChangeState={setStyleState}
                onFocus={() => setBodyFocused(true)}
                placeholder="Start writing…"
                variant="document"
              />
            </Pressable>
          )}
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
    </ScreenChrome>
  );
}
