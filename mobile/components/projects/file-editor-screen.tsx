import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { KeepOfflineButton } from "@/components/library/keep-offline-button";
import { artifactBytes, localArtifactText, previewArtifact } from "@/src/artifacts-client";
import { isEditableFileName, isNativeDocument } from "../../../lib/library/artifact-types";
import { useNetworkStatus } from "@/src/network-status";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { hasPendingAction } from "@/src/offline/actions";
import { FILE_UNAVAILABLE } from "@/src/offline/file-cache";
import { readFile } from "@/src/offline/workspace";
import { fileKey, useWorkspaceId } from "@/src/offline/workspace-cache";
import { changeProject, saveFile } from "@/src/offline/workspace-actions";
import { queryKeys } from "@/src/query-client";

import { MarkdownRichEditor } from "@/components/markdown-rich-editor";
import { revealChatThread } from "@/components/chat-history-push";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { StackScreen } from "@/components/ui/stack-screen";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { setAgentMode } from "@/src/agent-mode";
import { useActiveChat } from "@/src/chat-context";
import {
  carryOutProjectFileRequest,
  type ProjectWorkspaceDto,
  type ProjectArtifactDto,
} from "@/src/projects-client";

/** Project file editor — enriched markdown for .md, plain otherwise. */
export function FileEditorScreen(props: {
  readonly projectId: string;
  readonly artifactId: string;
}) {
  const client = useQueryClient();
  const projectId = useWorkspaceId(props.projectId);
  const artifactId = useWorkspaceId(props.artifactId);
  const project = client.getQueryData<ProjectWorkspaceDto>(queryKeys.project(projectId));
  const linked = project?.artifacts.find((item) => item.id === artifactId);
  if (linked && !isEditableFileName(linked.pathname)) return <BinaryFile artifact={linked} />;
  return (
    <FileEditorScreenInner
      key={`${props.projectId}:${props.artifactId}`}
      projectId={projectId}
      artifactId={artifactId}
    />
  );
}

function BinaryFile({ artifact }: { artifact: ProjectArtifactDto }) {
  const { pathname } = artifact;
  const basename = pathname.split("/").pop() ?? artifact.title;
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void artifactBytes(pathname, controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [pathname]);
  return (
    <StackScreen>
      <View className="gap-4 p-5">
        <Text>{basename}</Text>
        {error && <Text tone="muted">{error}</Text>}
        <Button label={isNativeDocument(pathname) ? "Preview" : "Share / Open"} onPress={() => {
          void previewArtifact({ pathname, basename }).then(() => setError(undefined)).catch((cause) => setError(cause.message));
        }} />
        <KeepOfflineButton pathname={pathname} />
      </View>
    </StackScreen>
  );
}

function FileEditorScreenInner({
  projectId,
  artifactId,
}: {
  readonly projectId: string;
  readonly artifactId: string;
}) {
  const { selectChat, setActiveProjectId } = useActiveChat();
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { flushNow } = useOfflineSyncStatus();
  const [artifact, setArtifact] = useState<ProjectArtifactDto | null>(null);
  const [path, setPath] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [carryingOut, setCarryingOut] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [baseline, setBaseline] = useState<{ title: string; content: string } | null>(null);
  const initialized = useRef(false);
  const loadSeqRef = useRef(0);

  const isMarkdown = useMemo(() => {
    const name = artifact?.pathname ?? "";
    return /\.(md|markdown)$/i.test(name) || name.includes("/docs/plans/");
  }, [artifact?.pathname]);

  const loadFile = useCallback(
    async (seq: number) => {
      try {
        const key = fileKey(projectId, artifactId);
        const cached = client.getQueryData<Awaited<ReturnType<typeof saveFile>>>(key);
        // A newly linked file has not yet acquired a project file query.
        const linked = client.getQueryData<ProjectWorkspaceDto>(queryKeys.project(projectId))
          ?.artifacts.find((item) => item.id === artifactId);
        const text = !cached && linked ? localArtifactText(linked.pathname) : undefined;
        const local = linked && text !== undefined ? {
          artifact: linked,
          path: linked.pathname,
          content: text.replace(/^---\n[\s\S]*?\n---\n/, ""),
        } : undefined;
        if (!cached && !local && !onlineManager.isOnline()) throw new Error(FILE_UNAVAILABLE);
        const row = cached ?? local ?? await readFile(client, projectId, artifactId, new AbortController().signal);
        if (loadSeqRef.current !== seq) return;
        if (!isEditableFileName(row.artifact.pathname)) throw new Error("Open this file from Files.");
        if (!cached) client.setQueryData(key, row);
        setArtifact(row.artifact);
        setPath(row.path);
        if (!initialized.current) {
          initialized.current = true;
          setTitle(row.artifact.title);
          setContent(row.content);
          setBaseline({ title: row.artifact.title, content: row.content });
        }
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
    [client, projectId, artifactId],
  );

  const reload = useCallback(() => {
    const seq = ++loadSeqRef.current;
    setReloading(true);
    void loadFile(seq);
  }, [loadFile]);

  useEffect(() => {
    const seq = ++loadSeqRef.current;
    void loadFile(seq);
    return () => {
      loadSeqRef.current += 1;
    };
  }, [loadFile]);

  const isDirty =
    baseline !== null &&
    (title.trim() !== baseline.title || content !== baseline.content);

  const applySaveResponse = useCallback(
    (
      row: Awaited<ReturnType<typeof saveFile>>,
      sentTitle: string,
      sentContent: string,
    ) => {
      setArtifact(row.artifact);
      setPath(row.path);
      setBaseline({ title: row.artifact.title, content: row.content });
      const draftUnchanged =
        (title.trim() || "Untitled") === sentTitle && content === sentContent;
      if (draftUnchanged) {
        setTitle(row.artifact.title);
        setContent(row.content);
      }
    },
    [content, title],
  );

  const save = useCallback(() => {
    if (!isDirty || saving) return;
    const sentTitle = title.trim() || "Untitled";
    const sentContent = content;
    setSaving(true);
    setError(null);
    void saveFile(client, projectId, artifactId, sentTitle, sentContent)
      .then((row) => applySaveResponse(row, sentTitle, sentContent))
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not save file.",
        );
      })
      .finally(() => setSaving(false));
  }, [applySaveResponse, artifactId, client, content, isDirty, projectId, saving, title]);

  const confirmUnlink = useCallback(() => {
    Alert.alert("Unlink file?", title || "File", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unlink",
        style: "destructive",
        onPress: () => {
          void changeProject(client, projectId, { type: "remove-artifact", id: artifactId })
            .then(() => {
              if (router.canGoBack()) router.back();
              else
                router.replace(
                  `/projects/${encodeURIComponent(projectId)}`,
                );
            })
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not unlink file.",
              );
            });
        },
      },
    ]);
  }, [artifactId, client, projectId, title]);

  const carryOut = useCallback(() => {
    const run = () => {
      setCarryingOut(true);
      setError(null);
      void flushNow().then(() => {
        if (hasPendingAction(`project:${projectId}`)) {
          throw new Error("Wait for your file to sync, then try again.");
        }
        return carryOutProjectFileRequest(projectId, artifactId);
      })
        .then(async (result) => {
          setAgentMode("agent");
          setActiveProjectId(result.projectId);
          revealChatThread();
          await selectChat(result.chatId);
        })
        .catch((cause) => {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not start carry-out chat.",
          );
        })
        .finally(() => setCarryingOut(false));
    };

    if (isDirty) {
      const sentTitle = title.trim() || "Untitled";
      const sentContent = content;
      setSaving(true);
      void saveFile(client, projectId, artifactId, sentTitle, sentContent)
        .then((row) => {
          applySaveResponse(row, sentTitle, sentContent);
          run();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not save file.",
          );
        })
        .finally(() => setSaving(false));
      return;
    }
    run();
  }, [
    applySaveResponse,
    artifactId,
    client,
    content,
    flushNow,
    isDirty,
    projectId,
    selectChat,
    setActiveProjectId,
    title,
  ]);

  if (!loaded && error) {
    return (
      <StackScreen>
        <ErrorState
          title="Could not load file"
          message={error}
          onRetry={reload}
          retrying={reloading}
        />
      </StackScreen>
    );
  }

  if (!loaded) {
    return (
      <StackScreen>
        <LoadingCenter />
      </StackScreen>
    );
  }

  return (
    <StackScreen>
      <ScrollView
        className="flex-1 px-5"
        contentContainerClassName="pb-28 gap-4"
        contentContainerStyle={{ paddingTop: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <Text className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </Text>
        ) : null}

        <TextField
          variant="plain"
          className="text-xl font-semibold"
          style={{
            height: undefined,
            paddingTop: 0,
            paddingBottom: 0,
            fontSize: 20,
            lineHeight: 28,
          }}
          onChangeText={setTitle}
          placeholder="File title"
          value={title}
        />
        {path ? (
          <Text className="text-xs text-muted-foreground" numberOfLines={2}>
            {path}
          </Text>
        ) : null}

        {loaded ? (
          <MarkdownRichEditor
            key={`${projectId}:${artifactId}`}
            defaultValue={content}
            onChangeMarkdown={setContent}
            placeholder="File contents…"
            plainText={!isMarkdown}
          />
        ) : null}

        <View className="flex-row flex-wrap gap-3">
          <Button
            label="Save"
            loading={saving}
            loadingLabel="Saving…"
            variant="primary"
            size="inline"
            disabled={!isDirty}
            onPress={save}
          />
          {isMarkdown ? (
            <Button
              label="Carry out"
              disabled={offline || saving}
              loading={carryingOut}
              loadingLabel="Starting…"
              variant="secondary"
              size="inline"
              onPress={carryOut}
            />
          ) : null}
          <Button
            label="Unlink"
            variant="destructive"
            size="inline"
            onPress={confirmUnlink}
          />
        </View>
      </ScrollView>
    </StackScreen>
  );
}
