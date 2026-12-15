"use client";

import { memo, useEffect, useId, useMemo, useSyncExternalStore } from "react";
import { useAuiState } from "@assistant-ui/react";
import { markWebTurn } from "@/lib/chat/web-turn-trace";

import { MarkdownContent } from "@/components/assistant-ui/elements/markdown-content";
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

export function useLivePartText(partId: string | undefined): string {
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
 * received buffer immediately. History that mounts complete shows at once —
 * no replay. Mid-line live deltas paint via the web live-reply buffer ahead
 * of eve's endOfLine snapshot.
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
  const text = liveText.length > partText.length ? liveText : partText;

  return (
    <StreamingMarkdownBody
      text={text}
      streaming={streaming}
      revealKey={revealKey}
      className={className}
    />
  );
});

/**
 * Props-driven variant for places that already hold `text` / `streaming`
 * (json-render segments, inspectors).
 */
export const StreamingMarkdownBody = memo(function StreamingMarkdownBody({
  text,
  streaming,
  revealKey,
  className,
}: {
  readonly text: string;
  readonly streaming: boolean;
  readonly revealKey?: string;
  readonly className?: string;
}) {
  const fallbackId = useId();
  const { visibleText, writing } = useStreamingReveal(
    text,
    streaming,
    undefined,
    revealKey ?? fallbackId,
  );
  const { closed, open } = useMemo(
    () => splitClosedAndOpen(visibleText),
    [visibleText],
  );
  // Guard with `!closed` so trailing blank lines never duplicate `closed`
  // alongside `visibleText`.
  const openSource =
    open.length === 0 && visibleText.length > 0 && !closed ? visibleText : open;
  const openDisplay = stabilizeStreamingMarkdown(openSource);
  const hasVisibleContent = Boolean(closed || openDisplay);
  const hasWord = process.env.NEXT_PUBLIC_STREAM_TRACE === "1" &&
    hasVisibleContent && (!writing || /\S+\s/.test(visibleText));
  useEffect(() => {
    if (hasWord) markWebTurn("word");
  }, [hasWord]);

  return (
    <div
      className={cn("aui-streaming-md", className)}
      aria-busy={writing}
      data-writing={writing && hasVisibleContent ? "true" : undefined}
      data-slot="streaming-markdown-body"
    >
      {closed ? <MarkdownContent text={closed} /> : null}
      {openDisplay ? <MarkdownContent text={openDisplay} /> : null}
    </div>
  );
});
