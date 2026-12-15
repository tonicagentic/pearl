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
import type { NoteDto } from "@/src/notes-client";
import { defaultNoteTitle } from "@/src/note-title";
import { isTempId, useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { readNote } from "@/src/offline/workspace";
import { cacheNote, deleteNote, useWorkspaceId, writeLocal } from "@/src/offline/workspace-cache";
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
  noteId: routeId,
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
  const noteId = useWorkspaceId(routeId);
  const insets = useSafeAreaInsets();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [styleState, setStyleState] = useState<StyleState | null>(null);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const editorRef = useRef<EnrichedMarkdownTextInputInstance | null>(null);
  const plainBodyRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const noteRef = useRef<NoteDto | null>(null);
  const titleRef = useRef(title);
  const markdownRef = useRef("");
  const keyboardHeight = useSharedValue(0);
  const accessoryPad = useSharedValue(0);
  const measuredAccessoryHeightRef = useRef(ACCESSORY_BAR_FALLBACK_HEIGHT);

  const noteQuery = useQuery({
    queryKey: queryKeys.note(noteId),
    queryFn: ({ signal }) => readNote(queryClient, noteId, signal),
    enabled: !offline && !isTempId(noteId),
    staleTime: 60_000,
  });
  const note = typeof noteQuery.data?.markdown === "string" ? noteQuery.data : null;

  useEffect(() => {
    if (!note) return;
    const prior = noteRef.current;
    const dirty = prior && ((titleRef.current.trim() || prior.title) !== prior.title ||
      markdownRef.current !== prior.markdown);
    if (dirty) return;
    if (prior && prior.markdown !== note.markdown) setEditorEpoch((value) => value + 1);
    noteRef.current = note;
    titleRef.current = note.title;
    markdownRef.current = note.markdown;
    setTitle(note.title);
    setError(null);
  }, [note]);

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
    documentKey: routeId,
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
      const row = { ...current, id: noteId, title: sentTitle, markdown: sentMarkdown, updatedAt: new Date().toISOString() };
      try {
        writeLocal(() => {
          enqueueMutation({ kind: "note:update", id: noteId, payload: { title: sentTitle, markdown: sentMarkdown } });
          cacheNote(queryClient, row);
        });
        noteRef.current = row;
        if (isCurrent()) setError(null);
        return true;
      } catch (cause) {
        if (isCurrent()) setError(cause instanceof Error ? cause.message : "Could not save document.");
        return false;
      }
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
    accessoryPad.set(showAccessory
      ? measuredAccessoryHeightRef.current
      : 0);
  }, [accessoryPad, showAccessory, showFormatBar]);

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
            deleteNote(queryClient, enqueueMutation, noteId);
            noteRef.current = null;
            if (router.canGoBack()) router.back();
            else router.replace("/library?kind=notes");
          },
        },
      ],
    );
  }, [cancelPendingSave, enqueueMutation, note?.title, noteId, queryClient]);

  const shareNote = useCallback(() => {
    const shareTitle =
      titleRef.current.trim() || note?.title || "Document";
    const body = markdownRef.current.trim();
    const message = body ? `${shareTitle}\n\n${body}` : shareTitle;
    void Share.share({ message, title: shareTitle }).catch(() => {});
  }, [note?.title]);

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

  if (!note) {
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

            <Pressable
              accessibilityLabel="Document body"
              className="min-h-0 flex-1"
              onPress={focusBody}
            >
              <MarkdownRichEditor
                key={`${routeId}:${editorEpoch}`}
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
