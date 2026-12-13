"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { InlineSpecMarkdown } from "@/components/json-render/chat-json-render";
import { useOptionalQuickPath } from "@/components/assistant-ui/elements/quick-path-context";
import { messageEnter } from "@/components/assistant-ui/elements/surfaces";
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";
import type { QuickConnectionPrompt } from "@/lib/chat/connection-prompt";
import type {
  QuickJobHandoffProposal,
  QuickStartedSession,
} from "@/lib/chat/job-handoff";
import { cn } from "@/lib/utils";

function QuickConnectionCard({
  prompt,
  disabled,
  onContinue,
}: {
  readonly prompt: QuickConnectionPrompt;
  readonly disabled: boolean;
  readonly onContinue: (resumeText: string) => void;
}) {
  const [connecting, setConnecting] = useState(false);
  const [openedAuth, setOpenedAuth] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConnect = async () => {
    if (!prompt.authorizeEndpoint || connecting) return;
    setConnecting(true);
    setError(null);
    try {
      const response = await fetch(prompt.authorizeEndpoint, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          prompt.connectionId ? { id: prompt.connectionId } : {},
        ),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          body?.error ?? `Could not start authorization (${response.status}).`,
        );
      }
      const data = (await response.json()) as { url?: string };
      if (!data.url) throw new Error("Authorization URL missing.");
      const url = new URL(data.url);
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("Unsafe authorization URL.");
      }
      const popup = window.open(url.href, "_blank", "noopener,noreferrer");
      if (!popup) {
        window.location.assign(url.href);
        return;
      }
      setOpenedAuth(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start authorization.",
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      data-slot="aui_quick-connection-card"
      className="bg-card border-border/80 mt-3 flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-foreground font-medium">
            Connect {prompt.label}
          </div>
          <div className="text-muted-foreground text-xs">
            {prompt.authorizeEndpoint
              ? openedAuth
                ? `Finish signing in to ${prompt.label} in the new tab, then continue below.`
                : `Authorize ${prompt.label} to continue without repeating your request.`
              : `Enable in ${prompt.settingsLabel}, then check again below.`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {prompt.authorizeEndpoint ? (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting || disabled}
              className="bg-foreground text-background hover:opacity-90 disabled:opacity-50 inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-xs font-medium transition-opacity"
            >
              {connecting
                ? "Opening…"
                : openedAuth
                  ? `Reconnect ${prompt.label}`
                  : `Connect ${prompt.label}`}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onContinue(prompt.resumePrompt)}
            disabled={disabled}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-50",
              openedAuth || !prompt.authorizeEndpoint
                ? "bg-foreground text-background hover:opacity-90"
                : "border-border text-foreground hover:bg-muted border",
            )}
          >
            {prompt.authorizeEndpoint
              ? "I’ve connected — continue"
              : "Check again"}
          </button>
          <Link
            href={prompt.settingsPath}
            className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-2"
          >
            Settings
          </Link>
        </div>
      </div>
      {error ? (
        <div className="text-destructive text-xs">{error}</div>
      ) : null}
    </div>
  );
}

function QuickStartedSessionCard({
  session,
}: {
  readonly session: QuickStartedSession;
}) {
  return (
    <div
      data-slot="aui_quick-started-session-card"
      className="bg-card border-border/80 mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-sm"
    >
      <div className="min-w-0">
        <div className="text-foreground font-medium">{session.title}</div>
        <div className="text-muted-foreground text-xs">
          {session.specialist
            ? `Started full Job session (${session.specialist}).`
            : "Started full Job session."}
        </div>
      </div>
      <Link
        href={session.href}
        className="bg-foreground text-background hover:opacity-90 inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium transition-opacity"
      >
        Open Job session →
      </Link>
    </div>
  );
}

function QuickJobHandoffCard({
  handoff,
  disabled,
}: {
  readonly handoff: QuickJobHandoffProposal;
  readonly disabled: boolean;
}) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [started, setStarted] = useState<QuickStartedSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (started) {
    return <QuickStartedSessionCard session={started} />;
  }

  const handleStartJob = async () => {
    if (starting || disabled) return;
    setStarting(true);
    setError(null);
    try {
      const response = await fetch("/api/chats", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pendingUserMessage: handoff.prompt,
          ...(handoff.specialist
            ? { builtinSpecialistKey: handoff.specialist }
            : {}),
          ...(handoff.projectId ? { projectId: handoff.projectId } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          body?.error ?? `Could not start Job (${response.status}).`,
        );
      }
      const data = (await response.json()) as {
        chat?: { id?: string };
      };
      const chatId = data.chat?.id;
      if (!chatId) throw new Error("Job session ID missing.");
      const session: QuickStartedSession = {
        chatId,
        href: `/chat/${encodeURIComponent(chatId)}`,
        title: handoff.title,
        ...(handoff.specialist ? { specialist: handoff.specialist } : {}),
      };
      setStarted(session);
      router.push(session.href);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not start Job.",
      );
    } finally {
      setStarting(false);
    }
  };

  return (
    <div
      data-slot="aui_quick-job-handoff-card"
      className="bg-card border-border/80 mt-3 flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-foreground font-medium">{handoff.title}</div>
          <div className="text-muted-foreground text-xs">{handoff.summary}</div>
        </div>
        <button
          type="button"
          onClick={() => void handleStartJob()}
          disabled={starting || disabled}
          className="bg-foreground text-background hover:opacity-90 disabled:opacity-50 inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-xs font-medium transition-opacity"
        >
          {starting ? "Starting Job…" : "Start Job →"}
        </button>
      </div>
      {error ? <div className="text-destructive text-xs">{error}</div> : null}
    </div>
  );
}

/** Renders session-free quick-path turns as normal chat bubbles. */
export function QuickTurnsOverlay() {
  const quick = useOptionalQuickPath();
  if (!quick) return null;
  const {
    turns,
    streamingText,
    streamingConnectionPrompts,
    streamingJobHandoff,
    streamingStartedSession,
    toolStatus,
    connectingLabel,
    isStreaming,
    tryQuickSend,
  } = quick;
  if (turns.length === 0 && !streamingText && !toolStatus && !isStreaming) {
    return null;
  }

  const handleContinue = (resumeText: string) => {
    void tryQuickSend({ text: resumeText, hasAttachments: false });
  };

  return (
    <div
      data-slot="aui_quick-turns"
      className="mb-6 flex flex-col gap-y-6"
    >
      {turns.map((turn, index) => {
        const isLatestAssistant =
          turn.role === "assistant" && index === turns.length - 1;
        return turn.role === "user" ? (
          <div
            key={turn.id}
            data-role="user"
            className={cn(
              messageEnter,
              "grid auto-rows-auto grid-cols-[minmax(72px,1fr)_auto] content-start gap-y-2 px-2 [&:where(>*)]:col-start-2",
            )}
          >
            <div className="bg-muted text-foreground rounded-xl px-4 py-2 wrap-break-word whitespace-pre-wrap">
              {turn.text}
            </div>
          </div>
        ) : (
          <div
            key={turn.id}
            data-role="assistant"
            className="px-2 text-[15px] leading-6"
          >
            <InlineSpecMarkdown
              text={turn.text}
              streaming={false}
              running={false}
              revealKey={`quick:${turn.id}`}
              onReply={handleContinue}
            />
            {isLatestAssistant &&
            turn.connectionPrompts &&
            turn.connectionPrompts.length > 0 ? (
              <div className="flex flex-col gap-2">
                {turn.connectionPrompts.map((prompt) => (
                  <QuickConnectionCard
                    key={prompt.provider}
                    prompt={prompt}
                    disabled={isStreaming}
                    onContinue={handleContinue}
                  />
                ))}
              </div>
            ) : null}
            {turn.startedSession ? (
              <QuickStartedSessionCard session={turn.startedSession} />
            ) : isLatestAssistant && turn.jobHandoff ? (
              <QuickJobHandoffCard
                handoff={turn.jobHandoff}
                disabled={isStreaming}
              />
            ) : null}
          </div>
        );
      })}
      {isStreaming && streamingText ? (
        <div
          data-role="assistant"
          className="px-2 text-[15px] leading-6"
        >
          <InlineSpecMarkdown
            text={streamingText}
            streaming
            running
            revealKey={`quick:live:${turns.length}`}
            onReply={handleContinue}
          />
          {streamingConnectionPrompts.length > 0 ? (
            <div className="flex flex-col gap-2">
              {streamingConnectionPrompts.map((prompt) => (
                <QuickConnectionCard
                  key={prompt.provider}
                  prompt={prompt}
                  disabled
                  onContinue={handleContinue}
                />
              ))}
            </div>
          ) : null}
          {streamingStartedSession ? (
            <QuickStartedSessionCard session={streamingStartedSession} />
          ) : streamingJobHandoff ? (
            <QuickJobHandoffCard handoff={streamingJobHandoff} disabled />
          ) : null}
        </div>
      ) : null}
      {isStreaming && !streamingText ? (
        <div className="px-2">
          <ThinkingIndicator label={toolStatus ?? connectingLabel} />
        </div>
      ) : null}
    </div>
  );
}
