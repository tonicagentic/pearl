import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Sharing from "expo-sharing";
import { EllipsisIcon, FileIcon, ShareIcon } from "@/components/ui/icons";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";
import { MarkdownRichEditor } from "@/components/markdown-rich-editor";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { SettingsRow } from "@/components/ui/settings-row";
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
        if (!editable) {
          if (loadSeqRef.current !== seq) return;
          setLoaded(true);
          setError("This file type opens via share, not the in-app editor.");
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
      baselineRef.current !== null &&
      contentRef.current !== baselineRef.current,
    [editable],
  );

  const { saving, scheduleSave } = useAutosaveDocument({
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
        void queryClient.invalidateQueries({ queryKey: queryKeys.library });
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
          void queryClient.invalidateQueries({ queryKey: queryKeys.library });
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
      <ScreenChrome title={basename} leading="back" contentPaddingTop={0}>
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
          <Text variant="caption" tone="destructive">
            {error}
          </Text>
        ) : null}

        {editable ? (
          <MarkdownRichEditor
            key={pathname}
            defaultValue={content}
            onChangeMarkdown={onChangeMarkdown}
            placeholder="File contents…"
            plainText={!isMarkdown}
            variant="document"
          />
        ) : (
          <Button
            label="Share / Open"
            variant="quiet"
            size="inline"
            onPress={() => void shareFile()}
          />
        )}

        {projectLinks.length > 0 ? (
          <View className="gap-2 pt-2">
            <Text variant="caption" tone="muted" weight="medium">
              Linked projects
            </Text>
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
