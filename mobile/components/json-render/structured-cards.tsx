import {
  clampRevealCount,
  criterionBarPercent,
  httpsPosterSrc,
  isHttpsGltfUrl,
  scoreRatioTone,
} from "../../../lib/json-render/model-3d";
import {
  openPreviewExternal,
  PreviewWebFrame,
  WebPreview,
} from "@/components/assistant-ui/elements/web-preview";
import { useActions } from "@json-render/react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  FileSpreadsheetIcon,
  MinusIcon,
} from "lucide-react-native";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import {
  Linking,
  Pressable,
  View,
} from "react-native";
import { Image as RNImage } from "@/components/ui/image";

type WebViewComponent = ComponentType<{
  source: { html?: string; uri?: string };
  style?: object;
  originWhitelist?: string[];
  sharedCookiesEnabled?: boolean;
  incognito?: boolean;
  scrollEnabled?: boolean;
  onLoadEnd?: () => void;
  onError?: () => void;
}>;

function loadWebView(): WebViewComponent | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-webview").WebView as WebViewComponent;
  } catch {
    return null;
  }
}

function asString(value: unknown): string {
  return value == null ? "" : String(value);
}

function asNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function asBool(value: unknown): boolean | null {
  if (value == null) return null;
  return Boolean(value);
}

function asObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      item != null && typeof item === "object" && !Array.isArray(item),
  );
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(asString) : [];
}

function asTraitArray(value: unknown): (string | false)[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (item === false) return false;
    if (item == null) return false;
    return String(item);
  });
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHttpsUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" ||
      (__DEV__ && parsed.protocol === "http:")
    );
  } catch {
    return false;
  }
}

function ModelViewerFrame({
  src,
  poster,
  autoRotate,
  title,
}: {
  readonly src: string;
  readonly poster: string | null;
  readonly autoRotate: boolean;
  readonly title: string | null;
}) {
  const WebView = useMemo(() => loadWebView(), []);
  const [failed, setFailed] = useState(false);
  const safeSrc = isSafeHttpsUrl(src) ? src : null;
  const safePoster = isSafeHttpsUrl(poster) ? poster : null;
  const html = useMemo(() => {
    if (!safeSrc) return "";
    const posterAttr = safePoster
      ? ` poster="${escapeHtmlAttr(safePoster)}"`
      : "";
    const rotateAttr = autoRotate ? " auto-rotate" : "";
    const csp =
      "default-src 'none'; script-src https://ajax.googleapis.com; style-src 'unsafe-inline'; img-src https: data: blob:; connect-src https: blob: data:; worker-src blob:;";
    return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta http-equiv="Content-Security-Policy" content="${csp}"/><meta name="viewport" content="width=device-width,initial-scale=1"/><script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js"></script><style>html,body{margin:0;height:100%;background:#111318}model-viewer{width:100%;height:100%;--poster-color:transparent}</style></head><body><model-viewer src="${escapeHtmlAttr(safeSrc)}"${posterAttr}${rotateAttr} camera-controls touch-action="pan-y" exposure="1" shadow-intensity="0.6" alt="${escapeHtmlAttr(title ?? "3D model")}"></model-viewer></body></html>`;
  }, [safeSrc, safePoster, autoRotate, title]);

  if (!WebView || failed || !safeSrc) {
    return (
      <View className="h-56 items-center justify-center gap-2 px-4">
        {safePoster ? (
          <RNImage
            source={{ uri: safePoster }}
            accessibilityLabel={title ?? "3D model"}
            className="h-28 w-full"
            contentFit="contain"
          />
        ) : null}
        {safeSrc ? (
          <Pressable onPress={() => void Linking.openURL(safeSrc)}>
            <Text variant="caption" className="underline">
              Open model
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <WebView
      source={{ html }}
      style={{ height: 224, width: "100%", backgroundColor: "#111318" }}
      originWhitelist={["about:blank", "https://ajax.googleapis.com"]}
      sharedCookiesEnabled={false}
      incognito
      scrollEnabled={false}
      onError={() => setFailed(true)}
    />
  );
}

function PreviewFrame({ url }: { readonly url: string }) {
  const [loading, setLoading] = useState(true);
  const [key, setKey] = useState(0);
  let origin = url;
  try {
    origin = new URL(url).host;
  } catch {
    /* keep raw */
  }

  useEffect(() => {
    setLoading(true);
    setKey((k) => k + 1);
  }, [url]);

  if (!url.toLowerCase().startsWith("https://")) {
    return <Text variant="caption">Preview needs an https URL.</Text>;
  }

  return (
    <WebPreview
      origin={origin}
      loading={loading}
      onReload={() => {
        setLoading(true);
        setKey((k) => k + 1);
      }}
      onOpenExternal={() => openPreviewExternal(url)}
    >
      <PreviewWebFrame
        key={key}
        url={url}
        onLoadEnd={() => setLoading(false)}
      />
    </WebPreview>
  );
}

/** Mobile json-render components for Model3D, WebPreview, Timeline, Comparison, Math, Score. */
export const structuredMobileCards = {
  Model3D: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const caption =
      element.props.caption == null ? null : asString(element.props.caption);
    const src = asString(element.props.src);
    const poster = httpsPosterSrc(
      element.props.poster == null ? null : asString(element.props.poster),
    );
    const autoRotate = asBool(element.props.autoRotate) !== false;
    const gltf = isHttpsGltfUrl(src) ? src.trim() : null;
    if (!gltf) {
      return (
        <Text variant="caption">Model needs an https .glb or .gltf URL.</Text>
      );
    }
    return (
      <View className="flex-col gap-2">
        {title ? (
          <Text variant="body" weight="medium">
            {title}
          </Text>
        ) : null}
        <View className="border-border/50 overflow-hidden rounded-lg border bg-[#111318]">
          <ModelViewerFrame
            src={gltf}
            poster={poster}
            autoRotate={autoRotate}
            title={title}
          />
        </View>
        {caption ? <Text variant="caption">{caption}</Text> : null}
      </View>
    );
  },

  WebPreview: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const title =
      element.props.title == null ? null : asString(element.props.title);
    const url = asString(element.props.url);
    return (
      <View className="flex-col gap-2">
        {title ? (
          <Text variant="body" weight="medium">
            {title}
          </Text>
        ) : null}
        <PreviewFrame url={url} />
      </View>
    );
  },

  Timeline: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const events = asObjectArray(element.props.events).map((event) => ({
      id: asString(event.id),
      when:
        event.when === "past" || event.when === "now" || event.when === "future"
          ? event.when
          : "past",
      time: asString(event.time),
      title: asString(event.title),
      detail: event.detail == null ? null : asString(event.detail),
    }));
    const count = clampRevealCount(
      events.length,
      element.props.visibleCount == null
        ? null
        : asNumber(element.props.visibleCount),
    );
    const shown = events.slice(0, count);
    return (
      <View className="flex-col">
        {shown.map((event, index) => {
          const isLast = index === shown.length - 1;
          const future = event.when === "future";
          const now = event.when === "now";
          return (
            <View key={event.id} className="flex-row gap-2">
              <Text
                variant="caption"
                className="w-14 pt-1 text-right font-mono tabular-nums"
              >
                {event.time}
              </Text>
              <View className="w-3 items-center">
                <View
                  className={cn(
                    "mt-1.5 size-2.5 rounded-full",
                    now && "bg-blue-500",
                    event.when === "past" && "bg-muted-foreground/70",
                    future && "border-muted-foreground/50 border-2 bg-transparent",
                  )}
                />
                {!isLast ? (
                  <View
                    className={cn(
                      "mt-1 min-h-6 w-px flex-1",
                      future ? "bg-border/40" : "bg-border/70",
                    )}
                  />
                ) : null}
              </View>
              <View className="min-w-0 flex-1 pb-4">
                <Text
                  variant="secondary"
                  weight={now ? "semibold" : "medium"}
                  className={cn(future && "opacity-60")}
                >
                  {event.title}
                </Text>
                {event.detail ? (
                  <Text variant="caption" className="mt-0.5 leading-relaxed">
                    {event.detail}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    );
  },

  ComparisonCard: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const traitLabels = asStringArray(element.props.traitLabels);
    const options = asObjectArray(element.props.options).map((option) => ({
      id: asString(option.id),
      name: asString(option.name),
      headline: asString(option.headline),
      traits: asTraitArray(option.traits),
    }));
    const recommendedId = asString(element.props.recommendedId);
    const reason = asString(element.props.reason);
    return (
      <View className="flex-col gap-3">
        <View className="flex-col gap-2">
          {options.map((option) => {
            const pick = option.id === recommendedId;
            return (
              <View
                key={option.id}
                className={cn(
                  "flex-col gap-2 rounded-lg border px-3 py-2.5",
                  pick
                    ? "border-foreground/30 bg-muted/40"
                    : "border-border/50",
                )}
              >
                <View className="flex-row items-baseline justify-between gap-2">
                  <Text variant="body" weight="medium">
                    {option.name}
                  </Text>
                  {pick ? (
                    <Text
                      variant="caption"
                      className="font-mono tracking-wide"
                    >
                      pick
                    </Text>
                  ) : null}
                </View>
                <Text variant="caption">{option.headline}</Text>
                <View className="flex-col gap-1.5">
                  {traitLabels.map((label, index) => {
                    const trait = option.traits[index];
                    const present = Boolean(trait);
                    return (
                      <View
                        key={`${option.id}-${label}`}
                        className="flex-row items-center gap-2"
                      >
                        <Icon
                          as={present ? CheckIcon : MinusIcon}
                          className={cn(
                            "size-3.5",
                            present
                              ? "text-foreground"
                              : "text-muted-foreground",
                          )}
                        />
                        <Text
                          variant="caption"
                          className={cn(!present && "opacity-55")}
                        >
                          {present && typeof trait === "string" ? trait : label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
        <Text variant="caption" className="leading-relaxed">
          {reason}
        </Text>
      </View>
    );
  },

  MathBlock: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const label =
      element.props.label == null ? null : asString(element.props.label);
    const steps = asObjectArray(element.props.steps).map((step) => ({
      expression: asString(step.expression),
      note: step.note == null ? null : asString(step.note),
    }));
    const count = clampRevealCount(
      steps.length,
      element.props.visibleSteps == null
        ? null
        : asNumber(element.props.visibleSteps),
    );
    const shown = steps.slice(0, count);
    return (
      <View className="flex-col gap-3">
        {label ? (
          <Text
            variant="caption"
            className="font-mono tracking-wide"
          >
            {label}
          </Text>
        ) : null}
        {shown.map((step, index) => (
          <View key={index} className="flex-col gap-0.5">
            <Text variant="secondary" className="font-mono leading-relaxed">
              {step.expression}
            </Text>
            {step.note ? <Text variant="caption">{step.note}</Text> : null}
          </View>
        ))}
      </View>
    );
  },

  ScoreBreakdown: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const verdict = asString(element.props.verdict);
    const total = asNumber(element.props.total);
    const outOf = asNumber(element.props.outOf);
    const tone = scoreRatioTone(total, outOf);
    const criteria = asObjectArray(element.props.criteria).map((item) => ({
      label: asString(item.label),
      score: asNumber(item.score),
      weight: asNumber(item.weight),
      note: item.note == null ? null : asString(item.note),
    }));
    const count = clampRevealCount(
      criteria.length,
      element.props.visibleCount == null
        ? null
        : asNumber(element.props.visibleCount),
    );
    const shown = criteria.slice(0, count);
    return (
      <View className="flex-col gap-3">
        <View className="flex-row items-baseline gap-2">
          <Text variant="body" weight="semibold" className="text-2xl tabular-nums">
            {total.toFixed(1)}
          </Text>
          <Text variant="caption">/ {outOf}</Text>
          <View
            className={cn(
              "ml-auto rounded-full px-2 py-0.5",
              tone === "positive" && "bg-emerald-500/15",
              tone === "warning" && "bg-amber-500/15",
              tone === "negative" && "bg-red-500/15",
            )}
          >
            <Text
              variant="caption"
              weight="medium"
              className={cn(
                "capitalize",
                tone === "positive" && "text-emerald-700 dark:text-emerald-300",
                tone === "warning" && "text-amber-800 dark:text-amber-200",
                tone === "negative" && "text-red-700 dark:text-red-300",
              )}
            >
              {verdict}
            </Text>
          </View>
        </View>
        <View className="flex-col gap-3">
          {shown.map((criterion) => {
            const width = criterionBarPercent(criterion.score, outOf);
            return (
              <View key={criterion.label} className="flex-col gap-1">
                <View className="flex-row items-baseline justify-between gap-2">
                  <Text variant="secondary" weight="medium">
                    {criterion.label}
                  </Text>
                  <Text variant="caption" className="font-mono tabular-nums">
                    ×{criterion.weight} · {criterion.score.toFixed(1)}
                  </Text>
                </View>
                <View className="bg-muted h-2 w-full overflow-hidden rounded-full">
                  <View
                    className="bg-foreground/70 h-full rounded-full"
                    style={{ width: `${width}%` }}
                  />
                </View>
                {criterion.note ? (
                  <Text variant="caption">{criterion.note}</Text>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
    );
  },

  ActionBrief: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const actions = useActions();
    const date = element.props.date == null ? null : asString(element.props.date);
    const heading =
      element.props.heading == null ? null : asString(element.props.heading);
    const items = asObjectArray(element.props.items).map((item) => ({
      category: asString(item.category),
      tone:
        item.tone === "positive" ||
        item.tone === "warning" ||
        item.tone === "info"
          ? item.tone
          : "neutral",
      title: asString(item.title),
      detail: asString(item.detail),
      meta: item.meta == null ? null : asString(item.meta),
      replyMessage:
        item.replyMessage == null ? null : asString(item.replyMessage),
    }));

    return (
      <View className="flex-col gap-2.5">
        {heading || date ? (
          <View className="flex-row items-baseline justify-between gap-2">
            {heading ? (
              <Text variant="body" weight="medium" className="flex-1">
                {heading}
              </Text>
            ) : null}
            {date ? <Text variant="caption">{date}</Text> : null}
          </View>
        ) : null}
        <View className="flex-col gap-2">
          {items.map((item, index) => {
            const pillBg =
              item.tone === "positive"
                ? "bg-emerald-500/15"
                : item.tone === "warning"
                  ? "bg-amber-500/15"
                  : item.tone === "info"
                    ? "bg-blue-500/15"
                    : "bg-muted";
            const pillText =
              item.tone === "positive"
                ? "text-emerald-700 dark:text-emerald-300"
                : item.tone === "warning"
                  ? "text-amber-800 dark:text-amber-200"
                  : item.tone === "info"
                    ? "text-blue-700 dark:text-blue-300"
                    : undefined;
            const content = (
              <View className="border-border/50 bg-background/60 flex-col gap-1.5 rounded-xl border px-3 py-2.5">
                <View className="flex-row items-center gap-2">
                  <View className={cn("rounded-md px-1.5 py-0.5", pillBg)}>
                    <Text
                      variant="caption"
                      weight="medium"
                      tone={item.tone === "neutral" ? "muted" : "default"}
                      className={cn("text-[11px]", pillText)}
                    >
                      {item.category}
                    </Text>
                  </View>
                  <Text
                    variant="secondary"
                    weight="medium"
                    tone="default"
                    numberOfLines={2}
                    className="min-w-0 flex-1"
                  >
                    {item.title}
                  </Text>
                  {item.meta ? (
                    <Text variant="caption" className="shrink-0">
                      {item.meta}
                    </Text>
                  ) : null}
                  {item.replyMessage ? (
                    <Icon
                      as={ChevronRightIcon}
                      className="text-muted-foreground size-3.5 shrink-0"
                    />
                  ) : null}
                </View>
                <Text variant="caption" className="leading-relaxed">
                  {item.detail}
                </Text>
              </View>
            );
            if (!item.replyMessage) {
              return <View key={`${item.title}-${index}`}>{content}</View>;
            }
            return (
              <Pressable
                key={`${item.title}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.category}: ${item.title}`}
                onPress={() =>
                  void actions.execute({
                    action: "reply",
                    params: { message: item.replyMessage! },
                  })
                }
                className="active:opacity-80"
              >
                {content}
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  },

  DocumentReview: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const actions = useActions();
    const [copied, setCopied] = useState(false);
    const documentName =
      element.props.documentName == null
        ? null
        : asString(element.props.documentName);
    const summary =
      element.props.summary == null ? null : asString(element.props.summary);
    const findings = asObjectArray(element.props.findings).map((item) => ({
      severity:
        item.severity === "high" || item.severity === "medium"
          ? item.severity
          : ("low" as const),
      section: item.section == null ? null : asString(item.section),
      title: asString(item.title),
      detail: asString(item.detail),
    }));
    const suggestedLanguageLabel =
      element.props.suggestedLanguageLabel == null
        ? "Suggested language"
        : asString(element.props.suggestedLanguageLabel);
    const suggestedLanguage =
      element.props.suggestedLanguage == null
        ? null
        : asString(element.props.suggestedLanguage);
    const followUpLabel =
      element.props.followUpLabel == null
        ? null
        : asString(element.props.followUpLabel);
    const followUpMessage =
      element.props.followUpMessage == null
        ? null
        : asString(element.props.followUpMessage);

    const highCount = findings.filter((f) => f.severity === "high").length;
    const medCount = findings.filter((f) => f.severity === "medium").length;
    const lowCount = findings.filter((f) => f.severity === "low").length;
    const tally = [
      highCount > 0 ? `${highCount} high` : null,
      medCount > 0 ? `${medCount} medium` : null,
      lowCount > 0 ? `${lowCount} low` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const copySuggested = () => {
      if (!suggestedLanguage) return;
      void Clipboard.setStringAsync(suggestedLanguage);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    };

    return (
      <View className="flex-col gap-3">
        <View className="flex-row items-baseline justify-between gap-2">
          <View className="min-w-0 flex-1 flex-col gap-0.5">
            <Text variant="body" weight="medium">
              {summary || `${findings.length} items flagged`}
            </Text>
            {documentName ? (
              <Text variant="caption" numberOfLines={1}>
                {documentName}
              </Text>
            ) : null}
          </View>
          {tally ? (
            <Text variant="caption" className="shrink-0">
              {tally}
            </Text>
          ) : null}
        </View>
        <View className="flex-col">
          {findings.map((finding, index) => {
            const badgeBg =
              finding.severity === "high"
                ? "bg-red-500/15"
                : finding.severity === "medium"
                  ? "bg-amber-500/15"
                  : "bg-muted";
            const badgeText =
              finding.severity === "high"
                ? "text-red-700 dark:text-red-300"
                : finding.severity === "medium"
                  ? "text-amber-800 dark:text-amber-200"
                  : undefined;
            const badgeLabel =
              finding.severity === "high"
                ? "HIGH"
                : finding.severity === "medium"
                  ? "MED"
                  : "LOW";
            return (
              <View
                key={`${finding.section ?? ""}-${finding.title}-${index}`}
                className={cn(
                  "flex-col gap-1 py-2.5",
                  index > 0 && "border-border/50 border-t",
                )}
              >
                <View className="flex-row items-center gap-2">
                  <View className={cn("rounded px-1.5 py-0.5", badgeBg)}>
                    <Text
                      variant="caption"
                      weight="semibold"
                      tone={finding.severity === "low" ? "muted" : "default"}
                      className={cn("text-[10px] tracking-wide", badgeText)}
                    >
                      {badgeLabel}
                    </Text>
                  </View>
                  <Text
                    variant="secondary"
                    weight="medium"
                    tone="default"
                    className="min-w-0 flex-1"
                  >
                    {finding.section
                      ? `${finding.section} · ${finding.title}`
                      : finding.title}
                  </Text>
                </View>
                <Text variant="caption" className="leading-relaxed">
                  {finding.detail}
                </Text>
              </View>
            );
          })}
        </View>
        {suggestedLanguage ? (
          <View className="bg-muted/60 border-border/50 flex-col gap-2 rounded-xl border px-3 py-2.5">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="caption" weight="medium">
                {suggestedLanguageLabel}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy suggested language"
                onPress={copySuggested}
                className="flex-row items-center gap-1 rounded-full px-2 py-0.5 active:opacity-70"
              >
                <Icon
                  as={copied ? CheckIcon : CopyIcon}
                  className="text-muted-foreground size-3"
                />
                <Text variant="caption" weight="medium">
                  {copied ? "Copied" : "Copy"}
                </Text>
              </Pressable>
            </View>
            <Text
              variant="secondary"
              tone="default"
              selectable
              className="leading-relaxed"
            >
              “{suggestedLanguage}”
            </Text>
          </View>
        ) : null}
        {followUpLabel && followUpMessage ? (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              void actions.execute({
                action: "reply",
                params: { message: followUpMessage },
              })
            }
            className="bg-primary self-start rounded-full px-3.5 py-2 active:opacity-80"
          >
            <Text
              variant="secondary"
              weight="medium"
              className="text-primary-foreground"
            >
              {followUpLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  },

  Shortlist: ({
    element,
  }: {
    element: { props: Record<string, unknown> };
  }) => {
    const actions = useActions();
    const title = asString(element.props.title);
    const subtitle =
      element.props.subtitle == null ? null : asString(element.props.subtitle);
    const items = asObjectArray(element.props.items).map((item) => ({
      name: asString(item.name),
      subtitle: item.subtitle == null ? null : asString(item.subtitle),
      badge: item.badge == null ? null : asString(item.badge),
      badgeTone:
        item.badgeTone === "positive" ||
        item.badgeTone === "warning" ||
        item.badgeTone === "info"
          ? item.badgeTone
          : "neutral",
      note: item.note == null ? null : asString(item.note),
    }));
    const totalCount =
      element.props.totalCount == null
        ? null
        : asNumber(element.props.totalCount);
    const remaining =
      totalCount != null && totalCount > items.length
        ? totalCount - items.length
        : 0;
    const fileName =
      element.props.fileName == null ? null : asString(element.props.fileName);
    const fileMeta =
      element.props.fileMeta == null ? null : asString(element.props.fileMeta);
    const filePath =
      element.props.filePath == null ? null : asString(element.props.filePath);
    const followUpLabel =
      element.props.followUpLabel == null
        ? null
        : asString(element.props.followUpLabel);
    const followUpMessage =
      element.props.followUpMessage == null
        ? null
        : asString(element.props.followUpMessage);

    return (
      <View className="flex-col gap-3">
        <View className="flex-row items-baseline justify-between gap-2">
          <Text variant="body" weight="medium" className="min-w-0 flex-1">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" className="shrink-0">
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View className="flex-col">
          {items.map((item, index) => {
            const pillBg =
              item.badgeTone === "positive"
                ? "bg-emerald-500/15"
                : item.badgeTone === "warning"
                  ? "bg-amber-500/15"
                  : item.badgeTone === "info"
                    ? "bg-blue-500/15"
                    : "bg-muted";
            const pillText =
              item.badgeTone === "positive"
                ? "text-emerald-700 dark:text-emerald-300"
                : item.badgeTone === "warning"
                  ? "text-amber-800 dark:text-amber-200"
                  : item.badgeTone === "info"
                    ? "text-blue-700 dark:text-blue-300"
                    : undefined;
            return (
              <View
                key={`${item.name}-${index}`}
                className={cn(
                  "flex-row items-center gap-2.5 py-2",
                  index > 0 && "border-border/50 border-t",
                )}
              >
                <View className="min-w-0 flex-1 flex-col gap-0.5">
                  <Text
                    variant="secondary"
                    weight="medium"
                    tone="default"
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  {item.subtitle ? (
                    <Text variant="caption" numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                  {item.note ? (
                    <Text variant="caption" className="leading-snug">
                      {item.note}
                    </Text>
                  ) : null}
                </View>
                {item.badge ? (
                  <View
                    className={cn("shrink-0 rounded-full px-2 py-0.5", pillBg)}
                  >
                    <Text
                      variant="caption"
                      weight="medium"
                      tone={item.badgeTone === "neutral" ? "muted" : "default"}
                      className={cn("text-[11px]", pillText)}
                    >
                      {item.badge}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
        {remaining > 0 ? (
          <Text variant="caption">
            +{remaining} more {fileName ? `in ${fileName}` : "entries"}
          </Text>
        ) : null}
        {fileName ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${fileName}`}
            onPress={() =>
              void actions.execute({
                action: "reply",
                params: {
                  message: filePath
                    ? `Show the full contents of ${filePath}`
                    : `Show the full list from ${fileName}`,
                },
              })
            }
            className="border-border/60 bg-background/60 flex-row items-center gap-2.5 rounded-xl border px-3 py-2.5 active:opacity-80"
          >
            <View className="size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15">
              <Icon
                as={FileSpreadsheetIcon}
                className="size-4 text-emerald-700 dark:text-emerald-300"
              />
            </View>
            <View className="min-w-0 flex-1 flex-col gap-0.5">
              <Text
                variant="secondary"
                weight="medium"
                tone="default"
                numberOfLines={1}
              >
                {fileName}
              </Text>
              {fileMeta ? (
                <Text variant="caption" numberOfLines={1}>
                  {fileMeta}
                </Text>
              ) : null}
            </View>
            <Icon
              as={ChevronRightIcon}
              className="text-muted-foreground size-3.5 shrink-0"
            />
          </Pressable>
        ) : null}
        {followUpLabel && followUpMessage ? (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              void actions.execute({
                action: "reply",
                params: { message: followUpMessage },
              })
            }
            className="bg-primary self-start rounded-full px-3.5 py-2 active:opacity-80"
          >
            <Text
              variant="secondary"
              weight="medium"
              className="text-primary-foreground"
            >
              {followUpLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  },
};
