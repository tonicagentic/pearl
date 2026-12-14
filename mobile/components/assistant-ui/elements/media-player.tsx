import { useEvent } from "expo";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PlayIcon } from "@/components/ui/icons";
import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { answerHttpsUrl } from "@/src/answer-https";
import { AnswerLink } from "./link-preview";

type ExpoVideo = typeof import("expo-video");

let expoVideo: ExpoVideo | null | undefined;

function getExpoVideo(): ExpoVideo | null {
  if (expoVideo !== undefined) return expoVideo;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expoVideo = require("expo-video") as ExpoVideo;
  } catch {
    expoVideo = null;
  }
  return expoVideo;
}

type VideoProps = {
  readonly src: string;
  readonly poster?: string;
  readonly title?: string;
  readonly showCaption?: boolean;
  readonly durationMs?: number;
  readonly className?: string;
};

function ExpoVideoPlayer({ src, poster, title, showCaption, durationMs, className }: VideoProps) {
  const mod = getExpoVideo()!;
  const [showPoster, setShowPoster] = useState(!!poster);
  const player = mod.useVideoPlayer(src, (p) => {
    p.loop = false;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  if (status === "error") {
    return <AnswerLink href={src} label={`Open ${title || "video"}`} />;
  }

  return (
    <View className={cn("w-full gap-1", className)}>
      <View className="aspect-video w-full overflow-hidden rounded-lg bg-black">
        {poster && showPoster ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Play ${title || "video"}`}
            onPress={() => {
              setShowPoster(false);
              player.play();
            }}
            className="h-full w-full items-center justify-center active:opacity-70"
          >
            <Image
              source={{ uri: poster }}
              className="absolute inset-0"
              contentFit="cover"
              onError={() => setShowPoster(false)}
            />
            <View className="size-11 items-center justify-center rounded-full bg-black/60">
              <Icon as={PlayIcon} className="size-5 text-white" />
            </View>
          </Pressable>
        ) : (
          <mod.VideoView
            accessibilityLabel={title}
            player={player}
            style={{ width: "100%", height: "100%" }}
            contentFit="contain"
            nativeControls
          />
        )}
      </View>
      {showCaption && (title || durationMs !== undefined) ? (
        <View className="flex-row items-center gap-2">
          {title ? (
            <Text variant="caption" numberOfLines={1} className="min-w-0 flex-1">
              {title}
            </Text>
          ) : null}
          {durationMs !== undefined && durationMs > 0 ? (
            <Text variant="caption" className="tabular-nums">
              {Math.max(1, Math.round(durationMs / 1000))}s
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function VideoPlayer(props: VideoProps) {
  const src = answerHttpsUrl(props.src);
  if (!src) return <Text variant="caption">Video needs an HTTPS URL.</Text>;
  if (!getExpoVideo()) {
    return <AnswerLink href={src} label={`Open ${props.title || "video"}`} />;
  }

  return (
    <ExpoVideoPlayer
      key={src}
      {...props}
      src={src}
      poster={answerHttpsUrl(props.poster) ?? undefined}
    />
  );
}
