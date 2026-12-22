import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { EllipsisIcon, FileIcon, ShareIcon } from "@/components/ui/icons";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";
import DocumentEditor, { type DocumentEditorRef } from "@/components/notes/document-editor";
import { FileChatToolbar } from "@/components/notes/document-toolbar";
import { FileChatSheet } from "@/components/notes/file-chat-sheet";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { isEditableFileName, MAX_EDITABLE_CHARS } from "../../../lib/library/artifact-upload";
import {
  cacheConfirmedArtifactText,
  deleteArtifact,
  shareArtifact,
  fetchArtifactText,
  localLibrary,
  saveArtifactText,
  type ArtifactsPayload,
  type ProjectArtifactLinkDto,
} from "@/src/artifacts-client";
import { queryKeys } from "@/src/query-client";
import { currentStore } from "@/src/offline/store";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

const SAVE_DEBOUNCE_MS = 800;

/** Text and Markdown files keep their original storage path across moves. */
export function LibraryArtifactEditor({
  pathname,
}: {
  readonly pathname: string;
}) {
  const queryClient = useQueryClient();
  const [store] = useState(currentStore);

  const basename = useMemo(() => {
    const parts = pathname.split("/");
    return parts[parts.length - 1] || pathname;
  }, [pathname]);

  const editable = isEditableFileName(basename);
  const isMarkdown = /\.(md|markdown)$/i.test(basename);
  const headerHeight = useStableHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  const foreground = useCSSVariable("--color-foreground") as string;
  const muted = useCSSVariable("--color-muted-foreground") as string;
  const rich = useRef<DocumentEditorRef>(null);
  const plain = useRef<ComponentRef<typeof TextInput>>(null);
  const selection = useRef("");
  const [plainFallback, setPlainFallback] = useState(false);
  const [focused, setFocused] = useState(false);
  const [chatSelection, setChatSelection] = useState<string | null>(null);

  const [content, setContent] = useState("");
  const [baseline, setBaseline] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectLinks, setProjectLinks] = useState<
    readonly ProjectArtifactLinkDto[]
  >([]);

  const contentRef = useRef(content);
  const baselineRef = useRef(baseline);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);
  useEffect(() => {
    baselineRef.current = baseline;
  }, [baseline]);

  const loadArtifact = useCallback(
    async (seq: number) => {
      try {
        const library = queryClient.getQueryData<ArtifactsPayload>(queryKeys.library) ?? localLibrary();
        const size = library.artifacts.find((row) => row.pathname === pathname)?.size;
        if (!editable || (size && size > MAX_EDITABLE_CHARS * 4)) {
          if (loadSeqRef.current !== seq) return;
          setLoaded(true);
          return;
        }
        const text = await fetchArtifactText(pathname);
        if (loadSeqRef.current !== seq) return;
        setContent(text);
        setBaseline(text);
        contentRef.current = text;
        baselineRef.current = text;
        setProjectLinks(
          library.projectLinks.filter((link) => link.pathname === pathname),
        );
        setLoaded(true);
        setError(null);
      } catch (cause) {
        if (loadSeqRef.current !== seq) return;
        setError(
          cause instanceof Error ? cause.message : "Failed to load file.",
        );
      } finally {
        if (loadSeqRef.current === seq) setReloading(false);
      }
    },
    [editable, pathname, queryClient],
  );

  const reload = useCallback(() => {
    const seq = ++loadSeqRef.current;
    setReloading(true);
    void loadArtifact(seq);
  }, [loadArtifact]);

  useEffect(() => {
    const seq = ++loadSeqRef.current;
    void loadArtifact(seq);
    return () => {
      loadSeqRef.current += 1;
    };
  }, [loadArtifact]);

  const isDirty = baseline !== null && content !== baseline;

  const isArtifactDirty = useCallback(
    () =>
      editable &&
      store === currentStore() &&
      baselineRef.current !== null &&
      contentRef.current !== baselineRef.current,
    [editable, store],
  );

  const { saving, scheduleSave, flushNow, cancelPending } = useAutosaveDocument({
    documentKey: pathname,
    debounceMs: SAVE_DEBOUNCE_MS,
    isDirty: isArtifactDirty,
    onSave: async ({ isCurrent }) => {
      const sent = contentRef.current;
      if (isCurrent()) setError(null);
      try {
        await saveArtifactText(pathname, sent);
        if (isCurrent()) {
          setBaseline(sent);
          baselineRef.current = sent;
        }
        if (store && store === currentStore()) queryClient.setQueryData(queryKeys.library, localLibrary());
        else if (!store) void queryClient.invalidateQueries({ queryKey: queryKeys.library });
        return true;
      } catch (cause) {
        if (isCurrent()) {
          setError(
            cause instanceof Error ? cause.message : "Could not save file.",
          );
        }
        return false;
      }
    },
    onUnmountSave: () => {
      void saveArtifactText(pathname, contentRef.current)
        .then(() => {
          if (store && store === currentStore()) queryClient.setQueryData(queryKeys.library, localLibrary());
          else if (!store) void queryClient.invalidateQueries({ queryKey: queryKeys.library });
        })
        .catch(() => {});
    },
  });

  const onChangeMarkdown = useCallback(
    (next: string) => {
      setContent(next);
      contentRef.current = next;
      scheduleSave();
    },
    [scheduleSave],
  );

  const shareFile = useCallback(async () => {
    try {
      if (await flushNow()) await shareArtifact({ pathname, basename });
    } catch (cause) {
      Alert.alert(
        "Could not share",
        cause instanceof Error ? cause.message : "Try again.",
      );
    }
  }, [basename, flushNow, pathname]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete from Files?", basename, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          cancelPending();
          void deleteArtifact(pathname)
            .then(() => {
              baselineRef.current = null;
              queryClient.setQueryData<ArtifactsPayload>(queryKeys.library, (current) => store ? localLibrary() : current && ({
                artifacts: current.artifacts.filter((row) => row.pathname !== pathname),
                projectLinks: current.projectLinks.filter((row) => row.pathname !== pathname),
              }));
              void queryClient.invalidateQueries({
                queryKey: queryKeys.library,
              });
              if (router.canGoBack()) router.back();
              else router.replace("/library");
            })
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not delete file.",
              );
            });
        },
      },
    ]);
  }, [basename, cancelPending, pathname, queryClient, store]);

  const openProject = useCallback(
    (projectId: string) => {
      router.push(
        `/projects/${encodeURIComponent(projectId)}` as never,
      );
    },
    [],
  );

  const headerActions = useMemo(
    () => [
      {
        label: "Share",
        systemImage: "square.and.arrow.up" as const,
        icon: ShareIcon,
        onPress: () => {
          void shareFile();
        },
      },
      {
        type: "menu" as const,
        label: "More",
        systemImage: "ellipsis" as const,
        icon: EllipsisIcon,
        onPress: confirmDelete,
        items: [
          {
            label: "Delete",
            systemImage: "trash" as const,
            destructive: true,
            onPress: confirmDelete,
          },
        ],
      },
    ],
    [confirmDelete, shareFile],
  );

  const statusLabel = error
    ? "Couldn't save"
    : saving
      ? "Saving…"
      : isDirty
        ? "Unsaved"
        : null;

  if (!loaded && error) {
    return (
      <ScreenChrome title={basename} leading="back" contentPaddingTop={headerHeight}>
        <ErrorState
          title="Could not load file"
          message={error}
          onRetry={reload}
          retrying={reloading}
        />
      </ScreenChrome>
    );
  }

  if (!loaded) {
    return (
      <ScreenChrome title={basename} leading="back" contentPaddingTop={headerHeight}>
        <LoadingCenter />
      </ScreenChrome>
    );
  }

  const tooLarge = editable && (baseline === null || baseline.length > MAX_EDITABLE_CHARS);
  const canEdit = editable && !tooLarge && !content.includes("\0");
  function dismiss() {
    rich.current?.command?.("blur");
    plain.current?.blur();
    setFocused(false);
    void flushNow();
  }

  return (
    <ScreenChrome title={basename} leading="back" contentPaddingTop={headerHeight} actions={headerActions}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={headerHeight}>
        {statusLabel ? (
          <Text className="px-5 py-1" variant="caption" tone={error ? "destructive" : "muted"}>
            {error || statusLabel}
          </Text>
        ) : null}
        {!canEdit ? (
          <ScrollView className="flex-1 px-5" contentContainerClassName="gap-3 py-4">
            <Text tone="muted">
              {tooLarge ? "Read only. Editing is limited to 202,000 characters. Open the original for the full file." :
                "This file is not editable as text."}
            </Text>
            <Button label="Share / Open" variant="quiet" size="inline" onPress={() => void shareFile()} />
            {tooLarge && content ? <Text selectable>{content.slice(0, MAX_EDITABLE_CHARS)}</Text> : null}
          </ScrollView>
        ) : isMarkdown && !plainFallback ? (
          <DocumentEditor
            ref={rich}
            loadMarkdown={async () => contentRef.current}
            foreground={foreground}
            muted={muted}
            onMarkdown={async (next) => onChangeMarkdown(next)}
            onFormat={async (format) => { selection.current = format.selection; }}
            onEditing={async (editing) => {
              setFocused(editing);
              if (!editing) await flushNow();
            }}
            onReady={async () => setFocused(false)}
            onFailure={async () => setPlainFallback(true)}
            dom={{
              useExpoDOMWebView: false, style: { flex: 1, backgroundColor: "transparent" },
              contentInsetAdjustmentBehavior: "never", automaticallyAdjustContentInsets: false,
              keyboardDisplayRequiresUserAction: false, hideKeyboardAccessoryView: true,
              allowsLinkPreview: false, onError: () => setPlainFallback(true),
            }}
          />
        ) : (
          <TextInput
            ref={plain}
            accessibilityLabel="File contents"
            className="flex-1 px-5 py-2 text-base text-foreground"
            style={{ fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" }}
            multiline textAlignVertical="top" autoCapitalize="none" autoCorrect={false} spellCheck={false}
            value={content} onChangeText={onChangeMarkdown}
            placeholder="File contents…" placeholderTextColor={muted}
            onSelectionChange={({ nativeEvent: { selection: range } }) => {
              selection.current = contentRef.current.slice(range.start, range.end);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => { setFocused(false); void flushNow(); }}
          />
        )}

        {focused && canEdit && chatSelection === null ? (
          <FileChatToolbar onChat={() => { setChatSelection(selection.current); dismiss(); }} onDismiss={dismiss} />
        ) : (
          <View style={{ paddingBottom: bottom }}>
            {projectLinks.map((link) => (
              <SettingsRow
                key={`${link.projectId}:${link.pathname}`}
                icon={<Icon as={FileIcon} className="size-4 text-muted-foreground" />}
                label={link.projectName}
                detail={link.title}
                onPress={() => openProject(link.projectId)}
              />
            ))}
          </View>
        )}
      </KeyboardAvoidingView>
      {canEdit ? (
        <FileChatSheet
          kind="artifact" fileId={pathname} title={basename} selection={chatSelection ?? ""}
          open={chatSelection !== null} flush={flushNow} getContent={() => contentRef.current}
          onClose={() => {
            setChatSelection(null);
            requestAnimationFrame(() => {
              if (plain.current) plain.current.focus();
              else rich.current?.command?.("focus");
            });
          }}
          onChange={({ content: next, version }) => {
            cancelPending();
            cacheConfirmedArtifactText(pathname, next, version);
            baselineRef.current = contentRef.current = next;
            setContent(next);
            setBaseline(next);
            setChatSelection("");
            selection.current = "";
            rich.current?.replaceSaved?.();
            if (store) queryClient.setQueryData(queryKeys.library, localLibrary());
            else void queryClient.invalidateQueries({ queryKey: queryKeys.library });
          }}
        />
      ) : null}
    </ScreenChrome>
  );
}
