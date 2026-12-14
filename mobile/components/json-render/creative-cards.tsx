import { chartSeriesLayout, clampVisibleCount } from "../../../lib/json-render/chart";
import {
  boardCells,
  fileLabel,
  formatDurationMs,
  pieceGlyph,
  rankLabel,
  stripAnsi,
} from "../../../lib/json-render/chess";
import { regionBarWidths } from "../../../lib/json-render/diagrams";
import { isHttpsPdfUrl } from "../../../lib/json-render/pdf-url";
import { AnswerLink } from "@/components/assistant-ui/elements/link-preview";
import { PreviewWebFrame } from "@/components/assistant-ui/elements/web-preview";
import { Icon } from "@/components/ui/icon";
import { ArrowUpRightIcon, PauseIcon, PlayIcon } from "@/components/ui/icons";
import { Image as RNImage } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { answerHttpsUrl } from "@/src/answer-https";
import { openWebUrl } from "@/src/open-web-url";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";

function asString(value: unknown): string {
  return value == null ? "" : String(value);
}

function asNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(asString) : [];
}

function asObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      item != null && typeof item === "object" && !Array.isArray(item),
  );
}

function asBool(value: unknown): boolean | null {
  if (value == null) return null;
  return Boolean(value);
}

function SettingsGroups({
  groups }: {
  readonly groups: readonly {
    readonly name: string;
    readonly rows: readonly { readonly label: string; readonly value: string }[];
  }[];
}) {
  return (
    <View className="flex-col gap-3">
      {groups.map((group) => (
        <View key={group.name} className="flex-col gap-1">
          <Text variant="secondary" tone="default" weight="semibold">
            {group.name}
          </Text>
          <View className="flex-col">
            {group.rows.map((row, index) => (
              <View
                key={`${group.name}-${row.label}`}
                className={cn(
                  "flex-row items-baseline justify-between gap-3 py-1.5",
                  index > 0 && "border-border/60 border-t",
                )}
              >
                <Text variant="caption">{row.label}</Text>
                <Text variant="secondary" tone="default" className="shrink text-right tabular-nums">
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function parseGroups(value: unknown) {
  return asObjectArray(value).map((group) => ({
    name: asString(group.name),
    rows: asObjectArray(group.rows).map((row) => ({
      label: asString(row.label),
      value: asString(row.value) })) }));
}

function aspectRatio(aspect: string | null): number {
  if (aspect === "9:16") return 9 / 16;
  if (aspect === "1:1") return 1;
  return 16 / 9;
}

/** Mobile json-render components for creative / data / artifact answer cards. */
export const creativeMobileCards = {
  PhotoEditSettings: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const image = answerHttpsUrl(element.props.image);
    const groups = parseGroups(element.props.groups);
    return (
      <View className="flex-col gap-3">
        {title ? (
          <Text variant="body" weight="medium">
            {title}
          </Text>
        ) : null}
        {image ? (
          <RNImage
            source={{ uri: image }}
            accessibilityLabel={title ?? "Photo preview"}
            className="h-40 w-full rounded-lg"
            contentFit="cover"
          />
        ) : null}
        <SettingsGroups groups={groups} />
      </View>
    );
  },

  MusicProdSettings: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const project =
      element.props.project == null ? null : asString(element.props.project);
    const bpm = element.props.bpm == null ? null : asString(element.props.bpm);
    const key = element.props.key == null ? null : asString(element.props.key);
    const meta = [project, bpm ? `${bpm} BPM` : null, key]
      .filter(Boolean)
      .join(" · ");
    const tracks = asObjectArray(element.props.tracks);
    const groups = parseGroups(element.props.groups);
    return (
      <View className="flex-col gap-3">
        <View className="flex-col gap-0.5">
          {title ? (
            <Text variant="body" weight="medium">
              {title}
            </Text>
          ) : null}
          {meta ? <Text variant="caption">{meta}</Text> : null}
        </View>
        {tracks.length > 0 ? (
          <View className="flex-col gap-1.5">
            <Text variant="secondary" tone="default" weight="semibold">
              Tracks
            </Text>
            {tracks.map((track, index) => {
              const muted = asBool(track.muted) === true;
              return (
                <View
                  key={index}
                  className={cn(
                    "flex-row items-baseline justify-between gap-2 py-1",
                    index > 0 && "border-t border-border/60 pt-2",
                    muted && "opacity-70",
                  )}
                >
                  <View className="min-w-0 flex-1 flex-col gap-0.5">
                    <Text variant="secondary" tone="default" weight="medium">
                      {asString(track.name)}
                      {muted ? " · muted" : ""}
                    </Text>
                    {track.role ? (
                      <Text variant="caption">{asString(track.role)}</Text>
                    ) : null}
                  </View>
                  {track.level ? (
                    <Text variant="caption">{asString(track.level)}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
        {groups.length > 0 ? <SettingsGroups groups={groups} /> : null}
      </View>
    );
  },

  VideoStoryboard: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const aspect =
      element.props.aspect === "9:16" ||
      element.props.aspect === "1:1" ||
      element.props.aspect === "16:9"
        ? element.props.aspect
        : null;
    const ratio = aspectRatio(aspect);
    const frames = asObjectArray(element.props.frames);
    return (
      <View className="flex-col gap-2">
        {title ? (
          <Text variant="body" weight="medium">
            {title}
          </Text>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View className="flex-row gap-2 pr-1">
            {frames.map((frame, index) => {
              const image = answerHttpsUrl(frame.image);
              const caption = [
                frame.beat == null ? null : asString(frame.beat),
                frame.duration == null ? null : asString(frame.duration) ]
                .filter(Boolean)
                .join(" · ");
              return (
                <View key={index} className="w-36 flex-col gap-1">
                  <View
                    className="bg-muted/40 w-full overflow-hidden rounded-lg"
                    style={{ aspectRatio: ratio }}
                  >
                    {image ? (
                      <Pressable
                        accessibilityRole="link"
                        accessibilityLabel={`Open frame ${index + 1}${frame.label ? `: ${asString(frame.label)}` : ""}`}
                        onPress={() => openWebUrl(image)}
                        className="h-full w-full active:opacity-70"
                      >
                        <RNImage source={{ uri: image }} className="h-full w-full" contentFit="cover" />
                        <View className="absolute bottom-1 right-1 rounded-full bg-black/60 p-1">
                          <Icon as={ArrowUpRightIcon} className="size-3 text-white" />
                        </View>
                      </Pressable>
                    ) : (
                      <View className="h-full w-full items-center justify-center">
                        <Text variant="caption">Frame {index + 1}</Text>
                      </View>
                    )}
                  </View>
                  {frame.label ? (
                    <Text variant="secondary" weight="medium" tone="default" numberOfLines={2}>
                      {asString(frame.label)}
                    </Text>
                  ) : null}
                  {caption ? <Text variant="caption">{caption}</Text> : null}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  },

  IndicatorCard: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title = asString(element.props.title);
    const source =
      element.props.source == null ? null : asString(element.props.source);
    const unit =
      element.props.unit == null ? "" : asString(element.props.unit);
    const value =
      element.props.value == null ? null : asString(element.props.value);
    const delta =
      element.props.delta == null ? null : asString(element.props.delta);
    const asOf =
      element.props.asOf == null ? null : asString(element.props.asOf);
    const points = Array.isArray(element.props.points)
      ? element.props.points.map((item: unknown) => asNumber(item))
      : [];
    const regions = asObjectArray(element.props.regions);
    const rows = asObjectArray(element.props.rows);
    const layout =
      points.length > 0
        ? chartSeriesLayout(points, clampVisibleCount(points.length, null))
        : null;
    const widths =
      regions.length > 0
        ? regionBarWidths(regions.map((region) => asNumber(region.value)))
        : [];
    const sourceUrl = answerHttpsUrl(source);
    const meta = [sourceUrl ? null : source, asOf].filter(Boolean).join(" · ");
    const series = (useCSSVariable("--color-chart-series") as string | undefined) ?? "#3169cf";
    return (
      <View className="flex-col gap-3">
        <View className="flex-col gap-0.5">
          <Text variant="body" weight="medium">
            {title}
          </Text>
          {meta ? <Text variant="caption">{meta}</Text> : null}
          <AnswerLink href={sourceUrl} variant="caption" />
        </View>
        {value || delta ? (
          <View className="flex-row items-baseline justify-between gap-2">
            {value ? (
              <Text variant="display" weight="semibold" className="shrink tabular-nums">
                {value}
                {unit ? (
                  <Text variant="caption"> {unit}</Text>
                ) : null}
              </Text>
            ) : (
              <View />
            )}
            {delta ? <Text variant="caption">{delta}</Text> : null}
          </View>
        ) : null}
        {layout && layout.linePath ? (
          <Svg width="100%" height={72} viewBox="0 0 240 72">
            {layout.areaPath ? (
              <Path d={layout.areaPath} fill={series} fillOpacity={0.16} />
            ) : null}
            <Path
              d={layout.linePath}
              fill="none"
              stroke={series}
              strokeWidth={2}
            />
            {layout.visible.length > 0 ? (
              <Circle
                cx={layout.visible[layout.visible.length - 1]!.x}
                cy={layout.visible[layout.visible.length - 1]!.y}
                r={3}
                fill={series}
              />
            ) : null}
          </Svg>
        ) : null}
        {regions.length > 0 ? (
          <View className="flex-col gap-2">
            {regions.map((region, index) => (
              <View key={index} className="flex-col gap-1">
                <View className="flex-row items-baseline justify-between gap-2">
                  <Text variant="secondary" weight="medium">
                    {asString(region.label)}
                  </Text>
                  <Text variant="caption">
                    {asNumber(region.value)}
                    {unit}
                    {region.hint ? ` · ${asString(region.hint)}` : ""}
                  </Text>
                </View>
                <View className="bg-chart-track h-1.5 w-full overflow-hidden rounded-full">
                  <View
                    className="bg-chart-series h-full rounded-full"
                    style={{ width: `${widths[index] ?? 0}%` }}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {rows.length > 0 ? (
          <View className="flex-col">
            {rows.map((row, index) => (
              <View
                key={index}
                className={cn(
                  "flex-row items-baseline justify-between gap-3 py-1.5",
                  index > 0 && "border-border/60 border-t",
                )}
              >
                <Text variant="caption">{asString(row.label)}</Text>
                <Text variant="secondary" tone="default" className="shrink text-right tabular-nums">{asString(row.value)}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {points.length === 0 && regions.length === 0 && rows.length === 0 ? (
          <Text variant="caption">No series or breakdown yet.</Text>
        ) : null}
      </View>
    );
  },

  Slides: ({ element }: { element: { props: Record<string, unknown> } }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const theme =
      element.props.theme == null ? null : asString(element.props.theme);
    const slides = asObjectArray(element.props.slides);
    const rawIndex =
      element.props.index == null ? 0 : Math.floor(asNumber(element.props.index));
    return (
      <SlideDeck
        key={`${title}-${rawIndex}`}
        slides={slides}
        initialIndex={rawIndex}
        meta={[title, theme].filter(Boolean).join(" · ")}
      />
    );
  },

  PdfArtifact: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title = asString(element.props.title);
    const src =
      element.props.src == null ? null : asString(element.props.src);
    const pages =
      element.props.pages == null ? null : asString(element.props.pages);
    const size =
      element.props.size == null ? null : asString(element.props.size);
    const updated =
      element.props.updated == null ? null : asString(element.props.updated);
    const embed = isHttpsPdfUrl(src);
    const meta = [pages, size, updated].filter(Boolean).join(" · ");
    return (
      <View className="flex-col gap-2">
        <View className="flex-col gap-0.5">
          <Text variant="body" weight="medium">
            {title}
          </Text>
          {meta ? <Text variant="caption">{meta}</Text> : null}
        </View>
        {embed && src ? (
          <>
            <PreviewWebFrame key={src} url={src} />
            <AnswerLink href={src} label={`Open ${title}`} />
          </>
        ) : (
          <Text variant="caption">
            {src ? "Preview needs an HTTPS PDF URL." : "PDF not available yet."}
          </Text>
        )}
      </View>
    );
  },

  ChessBoard: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const fen = asString(element.props.fen);
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const orientation =
      element.props.orientation === "black" ? "black" : "white";
    const lastMove =
      element.props.lastMove == null
        ? null
        : asString(element.props.lastMove);
    const moves = asStringArray(element.props.moves).slice(0, 20);
    const cells = boardCells({ fen, orientation, lastMove });
    return (
      <View className="flex-col gap-3">
        {title ? (
          <Text variant="body" weight="medium">
            {title}
          </Text>
        ) : null}
        <View className="aspect-square w-full max-w-[280px] overflow-hidden rounded-lg">
          {Array.from({ length: 8 }, (_, row) => (
            <View key={row} className="flex-1 flex-row">
              {cells.slice(row * 8, row * 8 + 8).map((cell) => (
                <View
                  key={`${cell.square.file}-${cell.square.rank}`}
                  className={cn(
                    "relative flex-1 items-center justify-center",
                    cell.light ? "bg-[#f0d9b5]" : "bg-[#b58863]",
                    cell.highlighted && "border-2 border-amber-400",
                  )}
                >
                  <Text variant="label" className="text-neutral-950">
                    {pieceGlyph(cell.piece)}
                  </Text>
                  {cell.square.file === 0 ? (
                    <Text className="absolute top-0.5 left-0.5 text-[8px] text-black/45">
                      {rankLabel(cell.square.rank)}
                    </Text>
                  ) : null}
                  {cell.square.rank === 0 ? (
                    <Text className="absolute right-0.5 bottom-0.5 text-[8px] text-black/45">
                      {fileLabel(cell.square.file)}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ))}
        </View>
        {lastMove ? <Text variant="caption">Last: {lastMove}</Text> : null}
        {moves.length > 0 ? (
          <Text variant="caption" className="leading-relaxed">
            {moves
              .map((move, index) =>
                index % 2 === 0
                  ? `${Math.floor(index / 2) + 1}. ${move}`
                  : move,
              )
              .join(" ")}
          </Text>
        ) : null}
      </View>
    );
  },

  TerminalBlock: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const command = asString(element.props.command);
    const cwd =
      element.props.cwd == null ? null : asString(element.props.cwd);
    const done = element.props.done !== false;
    const exitCode =
      element.props.exitCode == null ? 0 : asNumber(element.props.exitCode);
    const failed = done && exitCode !== 0;
    const duration = formatDurationMs(
      element.props.durationMs == null
        ? null
        : asNumber(element.props.durationMs),
    );
    const stdout = asStringArray(element.props.lines).map(stripAnsi);
    const stderr = asStringArray(element.props.stderr).map(stripAnsi);
    const all = [
      ...stdout.map((text) => ({ kind: "out" as const, text })),
      ...stderr.map((text) => ({ kind: "err" as const, text })) ];
    const visibleCap =
      element.props.visibleCount == null
        ? all.length
        : Math.max(
            0,
            Math.min(all.length, Math.floor(asNumber(element.props.visibleCount))),
          );
    const revealed = all.slice(0, visibleCap);
    const collapseAt =
      done && element.props.maxCollapsedLines != null
        ? Math.max(0, Math.floor(asNumber(element.props.maxCollapsedLines)))
        : null;
    const [expanded, setExpanded] = useState(false);
    const shown =
      collapseAt != null && !expanded
        ? revealed.slice(0, collapseAt)
        : revealed;
    const ink = element.props.variant !== "paper";
    const errorColor = ink ? "text-red-400" : "text-red-700 dark:text-red-400";
    const successColor = ink ? "text-emerald-400" : "text-emerald-700 dark:text-emerald-400";
    return (
      <View className={cn("overflow-hidden", ink && "rounded-lg bg-neutral-950 px-2.5")}>
        <View
          className={cn(
            "flex-row flex-wrap items-center gap-x-2 gap-y-1 border-b py-2",
            ink ? "border-neutral-800" : "border-border/60",
          )}
        >
          <Text
            variant="caption"
            tone="default"
            className={cn("min-w-0 flex-1 font-mono", ink && "text-neutral-200")}
            numberOfLines={2}
          >
            {cwd ? `${cwd} ` : ""}$ {command}
          </Text>
          {done ? (
            <Text
              variant="caption"
              className={failed ? errorColor : successColor}
            >
              exit {exitCode}
            </Text>
          ) : (
            <Text variant="caption" className={ink ? "text-neutral-300" : undefined}>running…</Text>
          )}
          {duration ? <Text variant="caption" className={ink ? "text-neutral-300" : undefined}>{duration}</Text> : null}
        </View>
        <View className="py-2">
          {shown.map((line, index) => (
            <Text
              key={index}
              variant="caption"
              className={cn(
                "font-mono",
                line.kind === "err"
                  ? errorColor
                  : ink
                    ? "text-neutral-300"
                    : undefined,
              )}
            >
              {line.text || " "}
              {!done && index === shown.length - 1 ? " ▍" : ""}
            </Text>
          ))}
          {element.props.truncated ? (
            <Text variant="caption" className={cn("mt-1", ink && "text-neutral-400")}>
              output truncated
            </Text>
          ) : null}
          {collapseAt != null && revealed.length > collapseAt ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              className="min-h-11 justify-center active:opacity-60"
              onPress={() => setExpanded((value) => !value)}
            >
              <Text variant="caption" className={cn("underline", ink && "text-neutral-200")}>
                {expanded
                  ? "Show less"
                  : `Show all ${revealed.length} lines`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  },

  AudioPlayback: ({
    element }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const artist =
      element.props.artist == null ? null : asString(element.props.artist);
    const duration =
      element.props.duration == null
        ? null
        : asString(element.props.duration);
    const src = answerHttpsUrl(element.props.src);
    const poster = answerHttpsUrl(element.props.poster);
    const meta = [artist, duration].filter(Boolean).join(" · ");
    if (!src) {
      return (
        <Text variant="caption">Audio needs an HTTPS URL.</Text>
      );
    }
    return (
      <AudioClipPlayer
        key={src}
        src={src}
        title={title}
        meta={meta || null}
        poster={poster}
      />
    );
  } };

function SlideDeck({
  slides,
  initialIndex,
  meta,
}: {
  slides: Record<string, unknown>[];
  initialIndex: number;
  meta: string;
}) {
  const [selected, select] = useState(initialIndex);
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const index = Math.max(0, Math.min(slides.length - 1, selected));
  const current = slides[index];
  if (!current) return null;
  const image = answerHttpsUrl(current.image);
  const bullets = asStringArray(current.bullets);
  const thumbWidth = 112;
  const reveal = (i: number, animated: boolean) =>
    strip.current?.scrollTo({ x: Math.max(0, (i - 1) * thumbWidth), animated });
  return (
    <View className="gap-2">
      <View className="flex-row items-baseline justify-between gap-2">
        <Text variant="caption" className="flex-1">{meta}</Text>
        <Text variant="caption" className="tabular-nums">{index + 1} / {slides.length}</Text>
      </View>
      <Text variant="label" weight="semibold" accessibilityRole="header">
        {asString(current.title)}
      </Text>
      {image ? (
        <RNImage
          source={{ uri: image }}
          accessibilityLabel={asString(current.title)}
          className="aspect-video w-full rounded-lg"
          contentFit="contain"
        />
      ) : null}
      {bullets.map((bullet, i) => (
        <View key={i} className="flex-row gap-2">
          <Text tone="muted">•</Text>
          <Text className="flex-1">{bullet}</Text>
        </View>
      ))}
      {current.notes ? <Text variant="secondary">Notes: {asString(current.notes)}</Text> : null}
      {slides.length > 1 ? (
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={() => reveal(index, false)}
        >
          {slides.map((slide, i) => {
            const thumb = answerHttpsUrl(slide.image);
            const active = i === index;
            const title = asString(slide.title);
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Slide ${i + 1}: ${title}`}
                onPress={() => {
                  select(i);
                  reveal(i, true);
                }}
                style={{ width: thumbWidth }}
                className="min-h-11 pr-2 active:opacity-60"
              >
                <View className={cn("flex-1 justify-center gap-1 border-b-2 py-1.5", active ? "border-foreground" : "border-border/60")}>
                  {thumb ? (
                    <RNImage source={{ uri: thumb }} className="aspect-video w-full rounded-md" contentFit="contain" />
                  ) : null}
                  <Text variant="caption" tone={active ? "default" : "muted"} weight={active ? "semibold" : "regular"} numberOfLines={2}>
                    {i + 1}. {title}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

function AudioClipPlayer({
  src,
  title,
  meta,
  poster }: {
  readonly src: string;
  readonly title: string | null;
  readonly meta: string | null;
  readonly poster: string | null;
}) {
  const player = useAudioPlayer(src);
  const status = useAudioPlayerStatus(player);
  const [failed, setFailed] = useState(false);
  const ended = status.didJustFinish || (
    !status.playing && status.duration > 0 && status.currentTime >= status.duration
  );
  const playing = status.playing && !ended;
  const toggle = async () => {
    setFailed(false);
    try {
      if (playing) {
        player.pause();
      } else {
        if (ended) await player.seekTo(0);
        player.play();
      }
    } catch {
      setFailed(true);
    }
  };
  return (
    <View className="flex-col gap-2">
      <View className="flex-row items-center gap-3">
        {poster ? (
          <RNImage
            source={{ uri: poster }}
            accessibilityLabel={title ?? "Audio"}
            className="h-14 w-14 shrink-0 rounded-md"
            contentFit="cover"
          />
        ) : null}
        <View className="min-w-0 flex-1 flex-col gap-0.5">
          <Text variant="body" weight="medium">{title || "Audio"}</Text>
          {meta ? <Text variant="caption">{meta}</Text> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? "Pause" : ended ? "Replay" : "Play"}
          onPress={toggle}
          className="size-11 items-center justify-center rounded-full bg-foreground active:opacity-70"
        >
          <Icon
            as={playing ? PauseIcon : PlayIcon}
            className="size-4 text-background"
          />
        </Pressable>
      </View>
      {status.error || failed ? (
        <Text variant="caption" tone="destructive">Couldn’t play audio.</Text>
      ) : status.duration > 0 ? (
        <View className="h-1 overflow-hidden rounded-full bg-muted">
          <View
            className="h-full rounded-full bg-foreground"
            style={{ width: `${ended ? 100 : Math.max(0, Math.min(100, (status.currentTime / status.duration) * 100))}%` }}
          />
        </View>
      ) : null}
    </View>
  );
}
