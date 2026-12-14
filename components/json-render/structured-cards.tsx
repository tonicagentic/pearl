"use client";

import { useActions } from "@json-render/react";
import { WebPreview } from "@/components/assistant-ui/elements/web-preview";
import { Model3DViewer } from "@/components/json-render/model-3d-card";
import {
  clampRevealCount,
  criterionBarPercent,
  scoreRatioTone,
} from "@/lib/json-render/model-3d";
import { cn } from "@/lib/utils";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  FileSpreadsheetIcon,
  MinusIcon,
} from "@/components/ui/icons";
import { useEffect, useState, type ReactNode } from "react";

function MetaLine({ children }: { readonly children: ReactNode }) {
  return <div className="text-muted-foreground text-[12px]">{children}</div>;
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
    return (
      <div className="text-muted-foreground text-[13px]">
        Preview needs an https URL.
      </div>
    );
  }

  return (
    <WebPreview
      origin={origin}
      loading={loading}
      onReload={() => {
        setLoading(true);
        setKey((k) => k + 1);
      }}
      onOpenExternal={() =>
        window.open(url, "_blank", "noopener,noreferrer")
      }
    >
      <iframe
        key={key}
        src={url}
        title="Preview"
        sandbox="allow-scripts allow-forms allow-popups"
        className="h-56 w-full border-0"
        onLoad={() => setLoading(false)}
      />
    </WebPreview>
  );
}

/** Web json-render components for Model3D, WebPreview, Timeline, Comparison, Math, Score. */
export const structuredWebCards = {
  Model3D: ({
    props,
  }: {
    props: {
      src: string;
      title: string | null;
      caption: string | null;
      poster: string | null;
      autoRotate: boolean | null;
    };
  }) => (
    <Model3DViewer
      src={props.src}
      title={props.title}
      caption={props.caption}
      poster={props.poster}
      autoRotate={props.autoRotate}
    />
  ),

  WebPreview: ({
    props,
  }: {
    props: { url: string; title: string | null };
  }) => (
    <div className="flex flex-col gap-2" data-slot="web-preview-card">
      {props.title ? (
        <div className="text-foreground text-[15px] font-medium">{props.title}</div>
      ) : null}
      <PreviewFrame url={props.url} />
    </div>
  ),

  Timeline: ({
    props,
  }: {
    props: {
      events: {
        id: string;
        when: "past" | "now" | "future";
        time: string;
        title: string;
        detail: string | null;
      }[];
      visibleCount: number | null;
    };
  }) => {
    const count = clampRevealCount(props.events.length, props.visibleCount);
    const events = props.events.slice(0, count);
    return (
      <div className="flex flex-col gap-0" data-slot="timeline">
        {events.map((event, index) => {
          const isLast = index === events.length - 1;
          const future = event.when === "future";
          const now = event.when === "now";
          return (
            <div key={event.id} className="grid grid-cols-[3.5rem_1rem_1fr] gap-x-2">
              <div className="text-muted-foreground py-1 text-right font-mono text-[11px] tabular-nums">
                {event.time}
              </div>
              <div className="relative flex flex-col items-center">
                <span
                  className={cn(
                    "mt-1.5 size-2.5 shrink-0 rounded-full",
                    now && "bg-blue-500 ring-2 ring-blue-500/30",
                    event.when === "past" && "bg-muted-foreground/70",
                    future && "border-muted-foreground/50 border-2 bg-transparent",
                  )}
                />
                {!isLast ? (
                  <span
                    className={cn(
                      "mt-1 w-px flex-1",
                      future ? "bg-border/40" : "bg-border/70",
                      "min-h-6",
                    )}
                  />
                ) : null}
              </div>
              <div className="pb-4">
                <div
                  className={cn(
                    "text-[13.5px] leading-snug",
                    now
                      ? "text-foreground font-semibold"
                      : "text-foreground font-medium",
                    future && "text-muted-foreground",
                  )}
                >
                  {event.title}
                </div>
                {event.detail ? (
                  <div className="text-muted-foreground mt-0.5 text-[12px] leading-relaxed">
                    {event.detail}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  },

  ComparisonCard: ({
    props,
  }: {
    props: {
      traitLabels: string[];
      options: {
        id: string;
        name: string;
        headline: string;
        traits: (string | false)[];
      }[];
      recommendedId: string;
      reason: string;
    };
  }) => (
    <div className="flex flex-col gap-3" data-slot="comparison-card">
      <div className="grid gap-2 sm:grid-cols-2">
        {props.options.map((option) => {
          const pick = option.id === props.recommendedId;
          return (
            <div
              key={option.id}
              className={cn(
                "flex flex-col gap-2 rounded-lg border px-3 py-2.5",
                pick
                  ? "border-foreground/30 bg-muted/40"
                  : "border-border/50",
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-foreground text-[14px] font-medium">
                  {option.name}
                </span>
                {pick ? (
                  <span className="text-muted-foreground font-mono text-[10px]">
                    pick
                  </span>
                ) : null}
              </div>
              <MetaLine>{option.headline}</MetaLine>
              <div className="flex flex-col gap-1.5">
                {props.traitLabels.map((label, index) => {
                  const trait = option.traits[index];
                  const present = Boolean(trait);
                  return (
                    <div
                      key={`${option.id}-${label}`}
                      className="flex items-center gap-2 text-[12px]"
                    >
                      {present ? (
                        <CheckIcon className="text-foreground size-3.5 shrink-0" />
                      ) : (
                        <MinusIcon className="text-muted-foreground size-3.5 shrink-0" />
                      )}
                      <span
                        className={
                          present
                            ? "text-foreground"
                            : "text-muted-foreground"
                        }
                      >
                        {present && typeof trait === "string" ? trait : label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-muted-foreground text-[13px] leading-relaxed">
        {props.reason}
      </p>
    </div>
  ),

  MathBlock: ({
    props,
  }: {
    props: {
      label: string | null;
      steps: { expression: string; note: string | null }[];
      visibleSteps: number | null;
    };
  }) => {
    const count = clampRevealCount(props.steps.length, props.visibleSteps);
    const steps = props.steps.slice(0, count);
    return (
      <div className="flex flex-col gap-3" data-slot="math-block">
        {props.label ? (
          <div className="text-muted-foreground font-mono text-[11px] tracking-wide">
            {props.label}
          </div>
        ) : null}
        {steps.map((step, index) => (
          <div key={index} className="flex flex-col gap-0.5">
            <div className="text-foreground font-mono text-[14px] leading-relaxed">
              {step.expression}
            </div>
            {step.note ? <MetaLine>{step.note}</MetaLine> : null}
          </div>
        ))}
      </div>
    );
  },

  ScoreBreakdown: ({
    props,
  }: {
    props: {
      verdict: string;
      total: number;
      outOf: number;
      criteria: {
        label: string;
        score: number;
        weight: number;
        note: string | null;
      }[];
      visibleCount: number | null;
    };
  }) => {
    const tone = scoreRatioTone(props.total, props.outOf);
    const count = clampRevealCount(props.criteria.length, props.visibleCount);
    const criteria = props.criteria.slice(0, count);
    return (
      <div className="flex flex-col gap-3" data-slot="score-breakdown">
        <div className="flex items-baseline gap-2">
          <span className="text-foreground text-2xl font-semibold tabular-nums">
            {props.total.toFixed(1)}
          </span>
          <span className="text-muted-foreground text-[13px]">
            / {props.outOf}
          </span>
          <span
            className={cn(
              "ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
              tone === "positive" &&
                "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
              tone === "warning" &&
                "bg-amber-500/15 text-amber-800 dark:text-amber-200",
              tone === "negative" &&
                "bg-red-500/15 text-red-700 dark:text-red-300",
            )}
          >
            {props.verdict}
          </span>
        </div>
        <div className="flex flex-col gap-3">
          {criteria.map((criterion) => {
            const width = criterionBarPercent(criterion.score, props.outOf);
            return (
              <div key={criterion.label} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="text-foreground font-medium">
                    {criterion.label}
                  </span>
                  <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                    ×{criterion.weight} · {criterion.score.toFixed(1)}
                  </span>
                </div>
                <div
                  role="meter"
                  aria-valuenow={Math.round(width)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={criterion.label}
                  className="bg-muted h-2 w-full overflow-hidden rounded-full"
                >
                  <div
                    className="bg-foreground/70 h-full rounded-full"
                    style={{ width: `${width}%` }}
                  />
                </div>
                {criterion.note ? <MetaLine>{criterion.note}</MetaLine> : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  },

  ActionBrief: ({
    props,
  }: {
    props: {
      date: string | null;
      heading: string | null;
      items: {
        category: string;
        tone: "neutral" | "positive" | "warning" | "info" | null;
        title: string;
        detail: string;
        meta: string | null;
        replyMessage: string | null;
      }[];
    };
  }) => {
    const actions = useActions();
    return (
      <div className="flex flex-col gap-2.5" data-slot="action-brief">
        {props.heading || props.date ? (
          <div className="flex items-baseline justify-between gap-2">
            {props.heading ? (
              <div className="text-foreground text-[14px] font-medium">
                {props.heading}
              </div>
            ) : null}
            {props.date ? <MetaLine>{props.date}</MetaLine> : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          {props.items.map((item, index) => {
            const pillClass =
              item.tone === "positive"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : item.tone === "warning"
                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                  : item.tone === "info"
                    ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                    : "bg-muted text-muted-foreground";
            const inner = (
              <div className="border-border/50 bg-background/60 flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                      pillClass,
                    )}
                  >
                    {item.category}
                  </span>
                  <span className="text-foreground min-w-0 flex-1 truncate text-[13.5px] font-medium">
                    {item.title}
                  </span>
                  {item.meta ? <MetaLine>{item.meta}</MetaLine> : null}
                  {item.replyMessage ? (
                    <ChevronRightIcon className="text-muted-foreground size-3.5 shrink-0" />
                  ) : null}
                </div>
                <div className="text-muted-foreground text-[12.5px] leading-relaxed">
                  {item.detail}
                </div>
              </div>
            );
            if (!item.replyMessage) {
              return <div key={`${item.title}-${index}`}>{inner}</div>;
            }
            return (
              <button
                key={`${item.title}-${index}`}
                type="button"
                onClick={() =>
                  void actions.execute({
                    action: "reply",
                    params: { message: item.replyMessage! },
                  })
                }
                className="w-full cursor-pointer transition-opacity hover:opacity-85"
              >
                {inner}
              </button>
            );
          })}
        </div>
      </div>
    );
  },

  DocumentReview: ({
    props,
  }: {
    props: {
      documentName: string | null;
      summary: string | null;
      findings: {
        severity: "high" | "medium" | "low";
        section: string | null;
        title: string;
        detail: string;
      }[];
      suggestedLanguageLabel: string | null;
      suggestedLanguage: string | null;
      followUpLabel: string | null;
      followUpMessage: string | null;
    };
  }) => {
    const actions = useActions();
    const [copied, setCopied] = useState(false);
    const highCount = props.findings.filter((f) => f.severity === "high").length;
    const medCount = props.findings.filter((f) => f.severity === "medium").length;
    const lowCount = props.findings.filter((f) => f.severity === "low").length;
    const tally = [
      highCount > 0 ? `${highCount} high` : null,
      medCount > 0 ? `${medCount} medium` : null,
      lowCount > 0 ? `${lowCount} low` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <div className="flex flex-col gap-3" data-slot="document-review">
        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-foreground text-[14px] font-medium">
              {props.summary || `${props.findings.length} items flagged`}
            </div>
            {props.documentName ? <MetaLine>{props.documentName}</MetaLine> : null}
          </div>
          {tally ? <MetaLine>{tally}</MetaLine> : null}
        </div>
        <div className="divide-border/50 flex flex-col divide-y">
          {props.findings.map((finding, index) => (
            <div
              key={`${finding.section ?? ""}-${finding.title}-${index}`}
              className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide",
                    finding.severity === "high" &&
                      "bg-red-500/15 text-red-700 dark:text-red-300",
                    finding.severity === "medium" &&
                      "bg-amber-500/15 text-amber-800 dark:text-amber-200",
                    finding.severity === "low" &&
                      "bg-muted text-muted-foreground",
                  )}
                >
                  {finding.severity === "high"
                    ? "HIGH"
                    : finding.severity === "medium"
                      ? "MED"
                      : "LOW"}
                </span>
                <span className="text-foreground text-[13.5px] font-medium">
                  {finding.section
                    ? `${finding.section} · ${finding.title}`
                    : finding.title}
                </span>
              </div>
              <div className="text-muted-foreground text-[12.5px] leading-relaxed">
                {finding.detail}
              </div>
            </div>
          ))}
        </div>
        {props.suggestedLanguage ? (
          <div className="bg-muted/60 border-border/50 flex flex-col gap-2 rounded-xl border px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground text-[11.5px] font-medium">
                {props.suggestedLanguageLabel ?? "Suggested language"}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(props.suggestedLanguage!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                }}
                className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium"
              >
                {copied ? (
                  <CheckIcon className="size-3" />
                ) : (
                  <CopyIcon className="size-3" />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="text-foreground text-[13px] leading-relaxed">
              “{props.suggestedLanguage}”
            </div>
          </div>
        ) : null}
        {props.followUpLabel && props.followUpMessage ? (
          <button
            type="button"
            onClick={() =>
              void actions.execute({
                action: "reply",
                params: { message: props.followUpMessage! },
              })
            }
            className="bg-primary text-primary-foreground self-start rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-opacity hover:opacity-85"
          >
            {props.followUpLabel}
          </button>
        ) : null}
      </div>
    );
  },

  Shortlist: ({
    props,
  }: {
    props: {
      title: string;
      subtitle: string | null;
      items: {
        name: string;
        subtitle: string | null;
        badge: string | null;
        badgeTone: "neutral" | "positive" | "warning" | "info" | null;
        note: string | null;
      }[];
      totalCount: number | null;
      fileName: string | null;
      fileMeta: string | null;
      filePath: string | null;
      followUpLabel: string | null;
      followUpMessage: string | null;
    };
  }) => {
    const actions = useActions();
    const remaining =
      props.totalCount != null && props.totalCount > props.items.length
        ? props.totalCount - props.items.length
        : 0;
    return (
      <div className="flex flex-col gap-3" data-slot="shortlist">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-foreground text-[14px] font-medium">
            {props.title}
          </div>
          {props.subtitle ? <MetaLine>{props.subtitle}</MetaLine> : null}
        </div>
        <div className="divide-border/50 flex flex-col divide-y">
          {props.items.map((item, index) => (
            <div
              key={`${item.name}-${index}`}
              className="flex items-center gap-2.5 py-2 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <div className="text-foreground truncate text-[13.5px] font-medium">
                  {item.name}
                </div>
                {item.subtitle ? (
                  <div className="text-muted-foreground truncate text-[12px]">
                    {item.subtitle}
                  </div>
                ) : null}
                {item.note ? <MetaLine>{item.note}</MetaLine> : null}
              </div>
              {item.badge ? (
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    item.badgeTone === "positive" &&
                      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                    item.badgeTone === "warning" &&
                      "bg-amber-500/15 text-amber-800 dark:text-amber-200",
                    item.badgeTone === "info" &&
                      "bg-blue-500/15 text-blue-700 dark:text-blue-300",
                    (!item.badgeTone || item.badgeTone === "neutral") &&
                      "bg-muted text-muted-foreground",
                  )}
                >
                  {item.badge}
                </span>
              ) : null}
            </div>
          ))}
        </div>
        {remaining > 0 ? (
          <MetaLine>
            +{remaining} more{" "}
            {props.fileName ? `in ${props.fileName}` : "entries"}
          </MetaLine>
        ) : null}
        {props.fileName ? (
          <button
            type="button"
            onClick={() =>
              void actions.execute({
                action: "reply",
                params: {
                  message: props.filePath
                    ? `Show the full contents of ${props.filePath}`
                    : `Show the full list from ${props.fileName}`,
                },
              })
            }
            className="border-border/60 bg-background/60 flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-opacity hover:opacity-85"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <FileSpreadsheetIcon className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-foreground truncate text-[13px] font-medium">
                {props.fileName}
              </div>
              {props.fileMeta ? <MetaLine>{props.fileMeta}</MetaLine> : null}
            </div>
            <ChevronRightIcon className="text-muted-foreground size-3.5 shrink-0" />
          </button>
        ) : null}
        {props.followUpLabel && props.followUpMessage ? (
          <button
            type="button"
            onClick={() =>
              void actions.execute({
                action: "reply",
                params: { message: props.followUpMessage! },
              })
            }
            className="bg-primary text-primary-foreground self-start rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-opacity hover:opacity-85"
          >
            {props.followUpLabel}
          </button>
        ) : null}
      </div>
    );
  },
};
