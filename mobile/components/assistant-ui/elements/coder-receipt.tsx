import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { answerHttpsUrl } from "@/src/answer-https";
import {
  buildCoderFileTree,
  type CoderHandoff,
  type CoderJobProgress,
} from "../../../../lib/chat/coder-receipt";
import { FileTree } from "./file-tree";
import { JobProgress } from "./job-progress";
import { LinkPreview } from "./link-preview";
import { VideoPlayer } from "./media-player";
import {
  LiveWebPreview,
  openPreviewExternal,
  WebPreview,
} from "./web-preview";

function PreviewFrame({
  url,
  authWall,
  screenshotUrl,
}: {
  readonly url: string;
  readonly authWall?: boolean;
  readonly screenshotUrl?: string;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const uri = answerHttpsUrl(url);
  if (!uri || !authWall) return <LiveWebPreview url={url} compact />;
  const screenshot = failedImage !== screenshotUrl ? answerHttpsUrl(screenshotUrl) : null;
  const open = () => openPreviewExternal(uri);

  return (
    <WebPreview
      origin={new URL(uri).host}
      loading={false}
      compact
      onOpenExternal={open}
    >
      {screenshot ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open preview to sign in"
          onPress={open}
          className="active:opacity-70"
        >
          <Image
            source={{ uri: screenshot }}
            className="h-40 w-full"
            contentFit="cover"
            onError={() => setFailedImage(screenshotUrl)}
          />
        </Pressable>
      ) : (
        <Text variant="caption">Preview requires sign-in. Open it externally.</Text>
      )}
    </WebPreview>
  );
}

export function CoderWorkingReceipt({
  title,
  progress,
  className,
}: {
  readonly title: string;
  readonly progress: CoderJobProgress;
  readonly className?: string;
}) {
  return (
    <JobProgress
      title={title}
      stages={progress.stages}
      stageIndex={progress.stageIndex}
      stageProgress={progress.stageProgress}
      eta="working"
      className={cn("rounded-none border-0 bg-transparent p-0 dark:bg-transparent", className)}
    />
  );
}

export function CoderSettledReceipt({
  handoff,
  className,
}: {
  readonly handoff: CoderHandoff;
  readonly className?: string;
}) {
  const tree = useMemo(
    () => (handoff.files?.length ? buildCoderFileTree(handoff.files) : null),
    [handoff.files],
  );

  return (
    <View className={cn("w-full gap-1.5", className)}>
      {handoff.summary ? (
        <Text
          variant="secondary"
          tone="default"
          numberOfLines={3}
        >
          {handoff.summary}
        </Text>
      ) : null}

      {tree ? (
        <FileTree
          nodes={tree.nodes}
          visibleCount={tree.nodes.length}
          totalAdditions={tree.totalAdditions}
          totalDeletions={tree.totalDeletions}
        />
      ) : null}

      {handoff.repo ? (
        <LinkPreview
          href={handoff.repo.url}
          title={`${handoff.repo.owner}/${handoff.repo.name}`}
          description={
            handoff.repo.branch ? `Branch ${handoff.repo.branch}` : undefined
          }
          layout="compact"
        />
      ) : null}

      {handoff.pullRequest ? (
        <LinkPreview
          href={handoff.pullRequest.url}
          title={`#${handoff.pullRequest.number} ${handoff.pullRequest.title}`}
          description={
            handoff.pullRequest.draft ? "Draft pull request" : "Pull request"
          }
          layout="compact"
        />
      ) : null}

      {handoff.preview ? (
        <PreviewFrame
          url={handoff.preview.url}
          authWall={handoff.preview.authWall}
          screenshotUrl={handoff.preview.screenshotUrl}
        />
      ) : null}

      {handoff.recording?.url ? (
        <VideoPlayer
          src={handoff.recording.url}
          showCaption
          poster={
            handoff.recording.posterUrl ?? handoff.preview?.screenshotUrl
          }
          title={handoff.recording.title ?? "Preview recording"}
          durationMs={handoff.recording.durationMs}
        />
      ) : null}
    </View>
  );
}
