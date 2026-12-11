import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { router } from "expo-router";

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
  fetchProjectFileContent,
  unlinkProjectArtifactRequest,
  updateProjectFileRequest,
  type ProjectArtifactDto,
} from "@/src/projects-client";

/** Project file editor — enriched markdown for .md, plain otherwise. */
export function FileEditorScreen(props: {
  readonly projectId: string;
  readonly artifactId: string;
}) {
  return (
    <FileEditorScreenInner
      key={`${props.projectId}:${props.artifactId}`}
      {...props}
    />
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
  const [artifact, setArtifact] = useState<ProjectArtifactDto | null>(null);
  const [path, setPath] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [carryingOut, setCarryingOut] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reloading, setReloading] = useState(false);
  const loadSeqRef = useRef(0);

  const isMarkdown = useMemo(() => {
    const name = artifact?.pathname ?? "";
    return /\.(md|markdown)$/i.test(name) || name.includes("/docs/plans/");
  }, [artifact?.pathname]);

  const loadFile = useCallback(
    async (seq: number) => {
      try {
        const row = await fetchProjectFileContent(projectId, artifactId);
        if (loadSeqRef.current !== seq) return;
        setArtifact(row.artifact);
        setPath(row.path);
        setTitle(row.artifact.title);
        setContent(row.content);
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
    [projectId, artifactId],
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

  const [baseline, setBaseline] = useState<{
    title: string;
    content: string;
  } | null>(null);
  useEffect(() => {
    if (loaded && artifact && baseline === null) {
      setBaseline({ title: artifact.title, content });
    }
  }, [artifact, baseline, content, loaded]);

  const isDirty =
    baseline !== null &&
    (title.trim() !== baseline.title || content !== baseline.content);

  const applySaveResponse = useCallback(
    (
      row: Awaited<ReturnType<typeof updateProjectFileRequest>>,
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
    void updateProjectFileRequest(projectId, artifactId, {
      title: sentTitle,
      content: sentContent,
    })
      .then((row) => applySaveResponse(row, sentTitle, sentContent))
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not save file.",
        );
      })
      .finally(() => setSaving(false));
  }, [applySaveResponse, artifactId, content, isDirty, projectId, saving, title]);

  const confirmUnlink = useCallback(() => {
    Alert.alert("Unlink file?", title || "File", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unlink",
        style: "destructive",
        onPress: () => {
          void unlinkProjectArtifactRequest(projectId, artifactId)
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
  }, [artifactId, projectId, title]);

  const carryOut = useCallback(() => {
    const run = () => {
      setCarryingOut(true);
      setError(null);
      void carryOutProjectFileRequest(projectId, artifactId)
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
      void updateProjectFileRequest(projectId, artifactId, {
        title: sentTitle,
        content: sentContent,
      })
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
    content,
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
