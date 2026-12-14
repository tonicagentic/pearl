import { useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { ArrowUpRightIcon } from "@/components/ui/icons";
import { Image } from "@/components/ui/image";
import { Text, type TextVariant } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { answerHttpsUrl } from "@/src/answer-https";
import { openWebUrl } from "@/src/open-web-url";
import { paper } from "./surfaces";

export function AnswerLink({
  href,
  label,
  variant = "secondary",
}: {
  readonly href: unknown;
  readonly label?: string;
  readonly variant?: TextVariant;
}) {
  const url = answerHttpsUrl(href);
  if (!url) {
    return label ? (
      <Text variant={variant} weight="medium" tone="default" className="shrink">
        {label}
      </Text>
    ) : null;
  }
  const text = label || url.replace(/^https:\/\//i, "");
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={text}
      accessibilityHint={`Opens ${new URL(url).host}`}
      onPress={() => openWebUrl(url)}
      className="min-h-11 shrink flex-row items-center gap-1 active:opacity-60"
    >
      <Text variant={variant} weight="medium" className="shrink text-chart-series" numberOfLines={2}>
        {text}
      </Text>
      <Icon as={ArrowUpRightIcon} className="size-3.5 text-chart-series" />
    </Pressable>
  );
}

export function LinkPreview({
  href,
  title,
  description,
  image,
  siteName,
  layout = "card",
  className,
}: {
  readonly href: string;
  readonly title?: string;
  readonly description?: string;
  readonly image?: string;
  readonly siteName?: string;
  readonly layout?: "card" | "compact";
  readonly className?: string;
}) {
  const url = answerHttpsUrl(href);
  const host = url ? new URL(url).host : href;
  const label = title ?? host;
  const site = siteName ?? host;
  const [failedImage, setFailedImage] = useState<string>();
  const thumbnail = image !== failedImage ? answerHttpsUrl(image) : null;
  const compact = layout === "compact";

  return (
    <Pressable
      accessibilityRole={url ? "link" : "summary"}
      accessibilityLabel={[label, description].filter(Boolean).join(", ")}
      accessibilityHint={url ? `Opens ${host}` : undefined}
      disabled={!url}
      onPress={url ? () => openWebUrl(url) : undefined}
      className={cn(
        "w-full",
        !compact && [paper, "overflow-hidden rounded-2xl"],
        url && "active:opacity-60",
        className,
      )}
    >
      {thumbnail && !compact ? (
        <Image
          source={{ uri: thumbnail }}
          className="aspect-[2/1] w-full"
          contentFit="cover"
          onError={() => setFailedImage(image)}
        />
      ) : null}
      <View className={cn("flex-row items-center gap-2", compact ? "min-h-11 py-1" : "p-3.5")}>
        {thumbnail && compact ? (
          <Image
            source={{ uri: thumbnail }}
            className="size-10 rounded-lg"
            contentFit="cover"
            onError={() => setFailedImage(image)}
          />
        ) : null}
        <View className="min-w-0 flex-1 gap-0.5">
          {!compact && site !== label ? (
            <Text variant="caption" numberOfLines={1}>{site}</Text>
          ) : null}
          <Text variant="secondary" tone="default" numberOfLines={2} weight="medium">
            {label}
          </Text>
          {description ? (
            <Text variant="caption" numberOfLines={compact ? 1 : 2}>
              {description}
            </Text>
          ) : null}
        </View>
        {url ? <Icon as={ArrowUpRightIcon} className="size-4 text-muted-foreground" /> : null}
      </View>
    </Pressable>
  );
}
