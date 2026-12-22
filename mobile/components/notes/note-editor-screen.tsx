import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  Keyboard,
  Platform,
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
} from "@/components/ui/icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";
import DocumentEditor, { type DocumentEditorRef } from "@/components/notes/document-editor";
import type { DocumentFormat } from "@/components/notes/document-format";
import { DocumentLinkToolbar, DocumentToolbar, FileChatToolbar } from "@/components/notes/document-toolbar";
import { FileChatSheet } from "@/components/notes/file-chat-sheet";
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
import { getLocal, hasStore, putLocal } from "@/src/offline/store";
import { readNote } from "@/src/offline/workspace";
import { cacheNote, deleteNote, useWorkspaceId, writeLocal } from "@/src/offline/workspace-cache";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

const SAVE_DEBOUNCE_MS = 800;
/** Fallback until the sticky accessory reports its real height. */
const ACCESSORY_BAR_FALLBACK_HEIGHT = 56;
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
  const params = useLocalSearchParams<{ returnTo?: string | string[]; compose?: string }>();
  const compose = params.compose === "1";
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
  const headerHeight = useStableHeaderHeight();
  const foreground = useCSSVariable("--color-foreground") as string;
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<DocumentFormat | null>(null);
  const [chatSelection, setChatSelection] = useState<string | null>(null);
  const plainSelection = useRef({ start: 0, end: 0 });
  const [link, setLink] = useState<{ destination: string | null } | null>(null);
  const [plainMarkdown, setPlainMarkdown] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const editorRef = useRef<DocumentEditorRef>(null);
  const pendingFocus = useRef(false);
  const titleInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const composeFocused = useRef(false);
  const generatedTitle = useRef<string | null>(null);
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
    if (prior && prior.markdown !== note.markdown) {
      setReady(false);
      setPlainMarkdown(null);
      setEditorEpoch((value) => value + 1);
    }
    if (!prior && compose && !note.markdown && note.title === defaultNoteTitle(new Date(note.createdAt))) {
      generatedTitle.current = note.title;
    }
    noteRef.current = note;
    titleRef.current = note.title === generatedTitle.current ? "" : note.title;
    markdownRef.current = note.markdown;
    setTitle(titleRef.current);
    setError(null);
  }, [compose, note]);

  // Creation intent belongs to this visit, not to empty content or a temporary ID.
  useEffect(() => {
    if (!compose || !note || composeFocused.current) return;
    const frame = requestAnimationFrame(() => {
      if (!navigation.isFocused() || !titleInputRef.current) return;
      composeFocused.current = true;
      titleInputRef.current.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [compose, navigation, note]);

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
  const editing = (titleFocused || bodyFocused) && !link && chatSelection === null;
  const showAccessory = chatSelection === null && (bodyFocused || !!link);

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
      generatedTitle.current = null;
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

  const showDetails = useCallback(() => {
    if (!note) return;
    return Alert.alert(
      "Document details",
      [
        note.projectName && `Project: ${note.projectName}`,
        `Updated ${formatNoteDate(note.updatedAt)}`,
        `Created ${formatNoteDate(note.createdAt)}`,
      ].filter(Boolean).join("\n"),
    );
  }, [note]);

  const showMore = useCallback(() => {
    Alert.alert("Document", undefined, [
      { text: "Share", onPress: shareNote },
      { text: "Details", onPress: showDetails },
      { text: "Delete", style: "destructive", onPress: confirmDelete },
      ...(Platform.OS === "android" ? [] : [{ text: "Cancel", style: "cancel" as const }]),
    ], { cancelable: true });
  }, [confirmDelete, shareNote, showDetails]);

  const headerActions = useMemo((): readonly ScreenChromeAction[] => {
    const actions: ScreenChromeAction[] = [
      {
        type: "menu",
        label: "More",
        systemImage: "ellipsis",
        icon: EllipsisIcon,
        onPress: showMore,
        items: [
          { label: "Share", systemImage: "square.and.arrow.up", onPress: shareNote },
          { label: "Details", systemImage: "info.circle", onPress: showDetails },
          {
            label: "Delete",
            systemImage: "trash",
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
    editing,
    confirmDelete,
    dismissEditorKeyboard,
    shareNote,
    showDetails,
    showMore,
  ]);

  const statusLabel = offline ? "Offline" : noteQuery.isRefetchError ? "Couldn’t refresh" : null;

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
        contentPaddingTop={headerHeight}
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

  const accessoryBar = (
    <View onLayout={onAccessoryLayout}>
      {plainMarkdown !== null ? (
        <FileChatToolbar
          onChat={() => {
            const { start, end } = plainSelection.current;
            setChatSelection(markdownRef.current.slice(start, end));
            dismissEditorKeyboard();
          }}
          onDismiss={dismissEditorKeyboard}
        />
      ) : link ? (
        <DocumentLinkToolbar destination={link.destination} onClose={closeLink} />
      ) : (
        <DocumentToolbar
          run={(command) => editorRef.current?.command(command)}
          onChat={() => {
            setChatSelection(format?.selection ?? "");
            dismissEditorKeyboard();
          }}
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

            {statusLabel ? (
              <Text variant="caption" tone="muted">{statusLabel}</Text>
            ) : null}
            <View className="flex-row items-center gap-2">
              <Icon as={FileTextIcon} className="size-5 text-muted-foreground" />
              <TextInput
                ref={titleInputRef}
                accessibilityLabel="Document title"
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
                placeholder="New document"
                placeholderTextColor={placeholderColor}
                returnKeyType="next"
                value={title}
              />
            </View>
          </View>

          <View className="min-h-0 flex-1" key={`${routeId}:${editorEpoch}`}>
            {plainMarkdown !== null ? (
              <TextInput
                ref={plainBodyRef}
                accessibilityLabel="Document body"
                multiline
                textAlignVertical="top"
                className="flex-1 px-5 py-2 text-base text-foreground"
                defaultValue={plainMarkdown}
                placeholder="Start writing…"
                onChangeText={onChangeMarkdown}
                onSelectionChange={({ nativeEvent }) => { plainSelection.current = nativeEvent.selection; }}
                onFocus={() => setBodyFocused(true)}
                onBlur={() => {
                  setBodyFocused(false);
                  void flushPendingSave();
                }}
              />
            ) : (
              <DocumentEditor
                ref={editorRef}
                loadMarkdown={async () => noteRef.current ? markdownRef.current : note.markdown}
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
                {note.markdown ? <LoadingCenter /> : (
                  <Text tone="muted" className="px-5 pt-1.5 text-[17px]">Start writing…</Text>
                )}
              </View>
            ) : null}
          </View>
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
        <FileChatSheet
          open={chatSelection !== null}
          title={title.trim() || note.title}
          kind="note"
          fileId={routeId}
          selection={chatSelection ?? ""}
          flush={flushPendingSave}
          getContent={() => markdownRef.current}
          onClose={() => {
            setChatSelection(null);
            requestAnimationFrame(focusBody);
          }}
          onChange={({ content, updatedAt }) => {
            const id = isTempId(routeId) ? getLocal<string>(`alias:${routeId}`) ?? noteId : noteId;
            const updated = { ...(noteRef.current ?? note), id, markdown: content, updatedAt };
            cancelPendingSave();
            noteRef.current = updated;
            markdownRef.current = content;
            writeLocal(() => {
              if (hasStore()) putLocal(`version:note:${id}`, Date.parse(updatedAt));
              cacheNote(queryClient, updated);
            });
            setChatSelection("");
            setFormat(null);
            if (plainBodyRef.current) {
              plainBodyRef.current.setNativeProps({ text: content });
              setPlainMarkdown(content);
            } else {
              editorRef.current?.replaceSaved?.();
            }
          }}
        />
      </View>
    </ScreenChrome>
  );
}
