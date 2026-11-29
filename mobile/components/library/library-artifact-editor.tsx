import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Sharing from "expo-sharing";
import { EllipsisIcon, ShareIcon } from "lucide-react-native";

import { MarkdownRichEditor } from "@/components/markdown-rich-editor";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import {
  deleteArtifact,
  downloadArtifactToCache,
  fetchArtifactText,
  listArtifacts,
  saveArtifactText,
  type ProjectArtifactLinkDto,
} from "@/src/artifacts-client";
import { queryKeys } from "@/src/query-client";

const SAVE_DEBOUNCE_MS = 800;

/** In-app Library file editor — text/markdown via PUT /api/artifacts/content. */
export function LibraryArtifactEditor({
  pathname,
}: {
  readonly pathname: string;
}) {
  const queryClient = useQueryClient();

  const basename = useMemo(() => {
    const parts = pathname.split("/");
    return parts[parts.length - 1] || pathname;
  }, [pathname]);

  const editable = isEditableCanvasPath(basename);
  const isMarkdown = useMemo(
    () => /\.(md|markdown)$/i.test(basename) || basename.includes("/docs/plans/"),
    [basename],
  );

  const [content, setContent] = useState("");
  const [baseline, setBaseline] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [projectLinks, setProjectLinks] = useState<
    readonly ProjectArtifactLinkDto[]
  >([]);

  const contentRef = useRef(content);
  const baselineRef = useRef(baseline);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);
  useEffect(() => {
    baselineRef.current = baseline;
  }, [baseline]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!editable) {
          if (!cancelled) {
            setLoaded(true);
            setError("This file type opens via share, not the in-app editor.");
          }
          return;
        }
        const [text, library] = await Promise.all([
          fetchArtifactText(pathname),
          queryClient.fetchQuery({
            queryKey: queryKeys.library,
            queryFn: listArtifacts,
            staleTime: 60_000,
          }),
        ]);
        if (!cancelled) {
          setContent(text);
          setBaseline(text);
          contentRef.current = text;
          baselineRef.current = text;
          setProjectLinks(
            library.projectLinks.filter((link) => link.pathname === pathname),
          );
          setLoaded(true);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Failed to load file.",
          );
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editable, pathname, queryClient]);

  const isDirty = baseline !== null && content !== baseline;

  const persistNow = useCallback(async () => {
    if (!editable || savingRef.current) return;
    const sent = contentRef.current;
    if (baselineRef.current === null || sent === baselineRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await saveArtifactText(pathname, sent);
      setBaseline(sent);
      baselineRef.current = sent;
      void queryClient.invalidateQueries({ queryKey: queryKeys.library });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save file.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [editable, pathname, queryClient]);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void persistNow();
    }, SAVE_DEBOUNCE_MS);
  }, [persistNow]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (
        editable &&
        baselineRef.current !== null &&
        contentRef.current !== baselineRef.current
      ) {
        void saveArtifactText(pathname, contentRef.current).then(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.library });
        });
      }
    };
  }, [editable, pathname, queryClient]);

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
      const file = await downloadArtifactToCache({ pathname, basename });
      if (Platform.OS === "ios") {
        await Share.share({ url: file.uri, title: basename });
        return;
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { dialogTitle: basename });
        return;
      }
      await Share.share({ message: basename, title: basename });
    } catch (cause) {
      Alert.alert(
        "Could not share",
        cause instanceof Error ? cause.message : "Try again.",
      );
    }
  }, [basename, pathname]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete from library?", basename, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void deleteArtifact(pathname)
            .then(() => {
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
  }, [basename, pathname, queryClient]);

  const openProject = useCallback(
    (projectId: string) => {
      router.push(
        `/workspaces/projects/${encodeURIComponent(projectId)}` as never,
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

  if (!loaded) {
    return (
      <ScreenChrome title={basename} leading="back" contentPaddingTop={0}>
        <LoadingCenter />
      </ScreenChrome>
    );
  }

  return (
    <ScreenChrome
      title={basename}
      leading="back"
      contentPaddingTop={0}
      actions={headerActions}
    >
      <ScrollView
        className="flex-1 px-5"
        contentContainerClassName="pb-28 gap-3"
        contentContainerStyle={{ paddingTop: 12 }}
        keyboardShouldPersistTaps="handled"
      >
        {statusLabel ? (
          <Text variant="caption" tone={error ? "destructive" : "muted"}>
            {statusLabel}
          </Text>
        ) : null}
        {error && !editable ? (
          <Text className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </Text>
        ) : null}

        {editable ? (
          <MarkdownRichEditor
            defaultValue={content}
            onChangeMarkdown={onChangeMarkdown}
            placeholder="File contents…"
            plainText={!isMarkdown}
            variant="document"
          />
        ) : (
          <Pressable
            className="rounded-full bg-foreground px-4 py-2.5 self-start"
            onPress={() => void shareFile()}
          >
            <Text className="text-sm font-medium text-background">
              Share / Open
            </Text>
          </Pressable>
        )}

        {projectLinks.length > 0 ? (
          <View className="gap-2 pt-2">
            <Text variant="caption" tone="muted" weight="medium">
              Linked projects
            </Text>
            {projectLinks.map((link) => (
              <Pressable
                key={`${link.projectId}:${link.pathname}`}
                className="rounded-xl border border-border px-3 py-2"
                onPress={() => openProject(link.projectId)}
              >
                <Text variant="label">{link.projectName}</Text>
                <Text variant="caption" tone="muted">
                  {link.title}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {saving ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator />
            <Text variant="caption" tone="muted">
              Saving…
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </ScreenChrome>
  );
}
