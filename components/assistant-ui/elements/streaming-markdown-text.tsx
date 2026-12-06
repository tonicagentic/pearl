"use client";

import { memo, useMemo, useSyncExternalStore } from "react";
import { useAuiState } from "@assistant-ui/react";

import { MarkdownContent } from "@/components/assistant-ui/elements/markdown-content";
import {
  STREAMING_TEXT_STYLES,
  StreamingTextCursorMark,
} from "@/components/StreamingText";
import {
  getWebLiveReplyParts,
  getWebLiveReplyVersion,
  subscribeWebLiveReply,
} from "@/lib/chat/web-live-reply";
import {
  splitClosedAndOpen,
  stabilizeStreamingMarkdown,
} from "@/lib/markdown-tail";
import { useStreamingReveal } from "@/lib/streaming-text-reveal";
import { cn } from "@/lib/utils";

function useLivePartText(partId: string | undefined): string {
  const version = useSyncExternalStore(
    subscribeWebLiveReply,
    getWebLiveReplyVersion,
    getWebLiveReplyVersion,
  );
  return useMemo(() => {
    void version;
    const parts = getWebLiveReplyParts();
    if (!partId) {
      return parts.map((part) => part.text).join("");
    }
    return parts.find((part) => part.id === partId)?.text ?? "";
  }, [partId, version]);
}

/**
 * Assistant reply with Pearl's full markdown renderer. Shows the full
 * received buffer immediately (optional tip fade). History that mounts
 * complete shows at once — no replay. Mid-line live deltas paint via the
 * web live-reply buffer ahead of eve's endOfLine snapshot.
 */
export const StreamingMarkdownText = memo(function StreamingMarkdownText({
  className,
}: {
  readonly className?: string;
}) {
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
  const streaming = useAuiState((s) => {
    const part = s.part;
    if (part.type !== "text") return false;
    const partStatus = part.status?.type;
    if (partStatus === "complete" || partStatus === "incomplete") return false;
    if (partStatus === "running") return true;
    // Missing part status: follow the turn so live replies still pace.
    return (
      s.message.role === "assistant" && s.message.status?.type === "running"
    );
  });

  const liveText = useLivePartText(partId);
  // Prefer the longer of snapshot text vs mid-line live buffer.
  const text =
    liveText.length > partText.length ? liveText : partText;

  const { visibleText, writing, fadeFromWord, tokens, visibleCount } =
    useStreamingReveal(text, streaming, undefined, revealKey);

  const settledSource =
    streaming &&
    visibleCount > 0 &&
    fadeFromWord < visibleCount &&
    tokens[visibleCount - 1]
      ? visibleText.slice(0, tokens[visibleCount - 1]!.start)
      : visibleText;
  const tip =
    streaming &&
    visibleCount > 0 &&
    fadeFromWord < visibleCount &&
    tokens[visibleCount - 1]
      ? tokens[visibleCount - 1]!.text.trim()
      : "";

  const { closed, open } = useMemo(
    () => splitClosedAndOpen(settledSource),
    [settledSource],
  );
  const openSource =
    open.length === 0 && tip.length === 0 && visibleText.length > 0
      ? visibleText
      : open;
  const openDisplay = stabilizeStreamingMarkdown(openSource);

  return (
    <div
      className={cn("aui-streaming-md", className)}
      aria-busy={writing}
      data-slot="streaming-markdown-text"
    >
      <style>{STREAMING_TEXT_STYLES}</style>
      {closed ? <MarkdownContent text={closed} /> : null}
      {openDisplay ? <MarkdownContent text={openDisplay} /> : null}
      {tip ? (
        <span className="st-word text-foreground/80">{tip}</span>
      ) : null}
      {writing ? (
        <p className="text-foreground/80 mt-0 mb-0">
          <StreamingTextCursorMark cursor="dot" />
        </p>
      ) : null}
    </div>
  );
});

/**
 * Props-driven variant for places that already hold `text` / `streaming`
 * (json-render segments, inspectors).
 */
export const StreamingMarkdownBody = memo(function StreamingMarkdownBody({
  text,
  streaming,
  className,
}: {
  readonly text: string;
  readonly streaming: boolean;
  readonly className?: string;
}) {
  const { visibleText, writing } = useStreamingReveal(text, streaming);
  const { closed, open } = useMemo(
    () => splitClosedAndOpen(visibleText),
    [visibleText],
  );
  const openDisplay = stabilizeStreamingMarkdown(open);

  return (
    <div
      className={cn("aui-streaming-md", className)}
      aria-busy={writing}
      data-slot="streaming-markdown-body"
    >
      <style>{STREAMING_TEXT_STYLES}</style>
      {closed ? <MarkdownContent text={closed} /> : null}
      {openDisplay ? <MarkdownContent text={openDisplay} /> : null}
      {writing ? (
        <p className="text-foreground/80 mt-0 mb-0">
          <StreamingTextCursorMark cursor="dot" />
        </p>
      ) : null}
    </div>
  );
});
