"use client";

import { Component, memo, useLayoutEffect, useMemo, useRef, type FC, type ReactNode } from "react";
import {
  ActionProvider,
  Renderer,
  StateProvider,
  VisibilityProvider,
} from "@json-render/react";
import type { Spec } from "@json-render/core";
import { useAui, useAuiState } from "@assistant-ui/react";
import {
  StreamingMarkdownBody,
  useLivePartText,
} from "@/components/assistant-ui/elements/streaming-markdown-text";
import { hasCardActions, inlineSegments, segmentRevealKey } from "@/lib/json-render/inline-spec";
import { chatRegistry } from "@/components/json-render/registry";

class SpecErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div
          role="status"
          className="border-border/60 bg-muted/20 text-muted-foreground rounded-xl border px-3.5 py-2.5 text-[13.5px]"
        >
          Couldn&apos;t display this card.
        </div>
      );
    }
    return this.props.children;
  }
}

const SpecSkeleton: FC = () => (
  <div
    role="status"
    aria-label="Loading card"
    className="flex flex-col gap-2.5 py-3"
  >
    <div className="bg-muted-foreground/15 h-4 w-1/3 animate-pulse rounded motion-reduce:animate-none" />
    <div className="bg-muted-foreground/10 h-3 w-3/4 animate-pulse rounded motion-reduce:animate-none" />
    <div className="bg-muted-foreground/10 h-3 w-1/2 animate-pulse rounded motion-reduce:animate-none" />
  </div>
);

const SpecBlock: FC<{
  readonly spec: Spec;
  readonly loading: boolean;
  readonly onReply: (message: string) => void;
}> = ({ spec, loading, onReply }) => {
  // ActionProvider captures its initial handlers. Keep the loading guard live
  // so a card mounted during streaming becomes actionable without remounting.
  const reply = useRef(loading ? null : onReply);
  useLayoutEffect(() => {
    reply.current = loading ? null : onReply;
  }, [loading, onReply]);
  const handlers = useMemo(
    () => ({
      reply: async (params: Record<string, unknown>) => {
        const message =
          typeof params.message === "string" ? params.message.trim() : "";
        if (message) reply.current?.(message);
      },
    }),
    [],
  );

  const interactive = hasCardActions(spec);
  return (
    <div
      data-slot="aui_json-render"
      aria-busy={loading || undefined}
      className={interactive
        ? "border-border/60 bg-muted/20 min-w-0 max-w-full rounded-xl border px-3.5 py-3"
        : "min-w-0 max-w-full"}
    >
      <SpecErrorBoundary>
        <StateProvider initialState={spec.state ?? {}}>
          <VisibilityProvider>
            <ActionProvider handlers={handlers}>
              <Renderer
                spec={spec}
                registry={chatRegistry}
                loading={loading}
                fallback={() => null}
              />
            </ActionProvider>
          </VisibilityProvider>
        </StateProvider>
      </SpecErrorBoundary>
    </div>
  );
};

/**
 * Props-driven inline spec + streaming markdown renderer (used by Quick Path
 * overlay as well as the canonical AssistantInlineText part).
 */
export const InlineSpecMarkdown: FC<{
  readonly text: string;
  readonly streaming: boolean;
  readonly running: boolean;
  readonly revealKey: string;
  readonly onReply: (message: string) => void;
}> = memo(function InlineSpecMarkdown({
  text,
  streaming,
  running,
  revealKey,
  onReply,
}) {
  const segments = useMemo(() => inlineSegments(text, running), [text, running]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          if (!segment.text.trim()) return null;
          return (
            <StreamingMarkdownBody
              key={`text-${index}`}
              text={segment.text}
              streaming={streaming}
              revealKey={segmentRevealKey(revealKey, index)}
            />
          );
        }
        if (segment.type === "spec-pending") {
          return index === 0 ? <SpecSkeleton key="pending" /> : null;
        }
        return (
          <SpecBlock
            key={`spec-${index}`}
            spec={segment.spec}
            loading={running}
            onReply={onReply}
          />
        );
      })}
    </div>
  );
});

/**
 * Assistant text part that may embed one or more inline json-render specs.
 * Reads the web live-reply buffer ahead of eve's endOfLine commits so cards
 * and surrounding prose stream at full speed without flashing raw JSONL.
 */
export const AssistantInlineText: FC = memo(function AssistantInlineText() {
  const aui = useAui();
  const partText = useAuiState((s) => {
    const part = s.part;
    return part.type === "text" ? (part.text ?? "") : "";
  });
  const partId = useAuiState((s) => {
    const part = s.part;
    return part.type === "text" && "id" in part && typeof part.id === "string"
      ? part.id
      : undefined;
  });
  const revealKey = useAuiState((s) => {
    const part = s.part;
    const id =
      part.type === "text" && "id" in part && typeof part.id === "string"
        ? part.id
        : "text";
    return `${s.message.id}:${id}`;
  });
  const partStreaming = useAuiState((s) => {
    const part = s.part;
    if (part.type !== "text") return false;
    const partStatus = part.status?.type;
    if (partStatus === "complete" || partStatus === "incomplete") return false;
    if (partStatus === "running") return true;
    return (
      s.message.role === "assistant" && s.message.status?.type === "running"
    );
  });
  const running = useAuiState(
    (s) =>
      s.message.role === "assistant" && s.message.status?.type === "running",
  );

  const liveText = useLivePartText(partId);
  const text = liveText.length > partText.length ? liveText : partText;

  return (
    <InlineSpecMarkdown
      text={text}
      streaming={partStreaming}
      running={running}
      revealKey={revealKey}
      onReply={(message) => {
        aui.thread.append(message);
      }}
    />
  );
});
