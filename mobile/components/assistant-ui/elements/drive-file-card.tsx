import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";

import {
  FileIcon,
  FileTextIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
} from "@/components/ui/icons";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  driveCanvasPath,
  drivePreviewKind,
  drivePreviewKindLabel,
  formatDriveFileSize,
  type DrivePreviewKind,
} from "../../../../lib/drive/file-ref";
import {
  downloadDriveFileToCache,
  fetchDriveFileMeta,
  fetchDriveFileText,
  type DriveFileMeta,
} from "@/src/drive-files";
import { useWorkspaceOptional } from "@/src/workspace-context";
import { openWebUrl } from "@/src/open-web-url";

function KindIcon({ kind }: { readonly kind: DrivePreviewKind }) {
  if (kind === "audio") {
    return <Icon as={MusicIcon} className="text-muted-foreground size-4" />;
  }
  if (kind === "pdf" || kind === "markdown" || kind === "text" || kind === "doc") {
    return <Icon as={FileTextIcon} className="text-muted-foreground size-4" />;
  }
  return <Icon as={FileIcon} className="text-muted-foreground size-4" />;
}

function DriveAudioPlayer({
  fileId,
  name,
}: {
  readonly fileId: string;
  readonly name: string;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void downloadDriveFileToCache({ fileId, name }).then((next) => {
      if (cancelled) return;
      if (!next) setFailed(true);
      else setUri(next);
    });
    return () => {
      cancelled = true;
    };
  }, [fileId, name]);

  if (failed) {
    return (
      <Text className="text-muted-foreground px-3.5 pb-3 text-xs">
        Couldn’t load audio.
      </Text>
    );
  }
  if (!uri) {
    return (
      <View className="items-start px-3.5 pb-3">
        <ActivityIndicator size="small" />
      </View>
    );
  }
  return <DriveAudioControls uri={uri} />;
}

function DriveAudioControls({ uri }: { readonly uri: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const ended =
    status.didJustFinish ||
    (!status.playing &&
      status.duration > 0 &&
      status.currentTime >= status.duration);
  const playing = status.playing && !ended;

  return (
    <View className="flex-row items-center gap-3 px-3.5 pb-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause" : ended ? "Replay" : "Play"}
        onPress={() => {
          if (playing) player.pause();
          else {
            if (ended) void player.seekTo(0);
            player.play();
          }
        }}
        className="bg-foreground size-11 items-center justify-center rounded-full"
      >
        <Icon
          as={playing ? PauseIcon : PlayIcon}
          className="text-background size-4"
        />
      </Pressable>
      {status.duration > 0 ? (
        <View className="bg-muted h-1 flex-1 overflow-hidden rounded-full">
          <View
            className="bg-foreground h-full rounded-full"
            style={{
              width: `${ended ? 100 : Math.max(0, Math.min(100, (status.currentTime / status.duration) * 100))}%`,
            }}
          />
        </View>
      ) : (
        <Text className="text-muted-foreground text-xs">Ready to play</Text>
      )}
    </View>
  );
}

export function DriveFileCard({
  file: fileProp,
  fileId,
  label,
}: {
  readonly file?: DriveFileMeta;
  readonly fileId?: string;
  readonly label?: string;
}) {
  const workspace = useWorkspaceOptional();
  const [file, setFile] = useState<DriveFileMeta | null>(
    fileProp ??
      (fileId ? { id: fileId, name: label?.trim() || "Drive file" } : null),
  );
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (fileProp) {
      setFile(fileProp);
      return;
    }
    if (!fileId) return;
    let cancelled = false;
    void fetchDriveFileMeta(fileId).then((meta) => {
      if (cancelled || !meta) return;
      setFile({ ...meta, name: meta.name || label?.trim() || "Drive file" });
    });
    return () => {
      cancelled = true;
    };
  }, [fileId, fileProp, label]);

  const kind = useMemo(
    () => drivePreviewKind({ name: file?.name, mimeType: file?.mimeType }),
    [file],
  );
  if (!file) return null;

  const size = formatDriveFileSize(file.size);
  const meta = [drivePreviewKindLabel(kind), size].filter(Boolean).join(" · ");

  const open = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const path = driveCanvasPath(file);
      if (kind === "markdown" || kind === "text" || kind === "doc") {
        const text = await fetchDriveFileText(file.id, {
          exportText: kind === "doc",
        });
        if (text == null) return;
        const markdownPath =
          kind === "markdown" && !/\.mdx?$/i.test(path) ? `${path}.md` : path;
        await workspace?.openPath(markdownPath, text);
        return;
      }
      if (kind === "pdf" || kind === "audio") {
        const local = await downloadDriveFileToCache({
          fileId: file.id,
          name: file.name,
        });
        if (!local) return;
        const previewPath =
          kind === "pdf" && !path.toLowerCase().endsWith(".pdf")
            ? `${path}.pdf`
            : path;
        await workspace?.openPath(previewPath, local);
        return;
      }
      if (file.webViewLink) openWebUrl(file.webViewLink);
    } finally {
      setOpening(false);
    }
  };

  return (
    <View className="border-border/50 bg-card w-full overflow-hidden rounded-2xl border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${file.name}`}
        onPress={() => void open()}
        className="flex-row items-start gap-3 px-3.5 py-3"
      >
        <View className="bg-foreground/5 size-9 items-center justify-center rounded-xl">
          <KindIcon kind={kind} />
        </View>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-foreground text-sm font-medium">
            {file.name}
          </Text>
          <Text className="text-muted-foreground mt-0.5 text-xs">
            {opening ? "Opening…" : meta}
          </Text>
        </View>
        {opening ? <ActivityIndicator size="small" /> : null}
      </Pressable>
      {kind === "audio" ? (
        <DriveAudioPlayer fileId={file.id} name={file.name} />
      ) : null}
      {file.webViewLink ? (
        <Pressable
          onPress={() => openWebUrl(file.webViewLink!)}
          className="px-3.5 pb-3"
        >
          <Text className="text-muted-foreground text-xs">Open in Drive</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

