"use client";

import Link from "next/link";

import {
  ComposerAddAttachment,
  ComposerAttachments,
  UserMessageAttachments,
} from "@/components/assistant-ui/elements/attachment.aui";
import { File } from "@/components/assistant-ui/elements/file";
import { AssistantThinking } from "@/components/assistant-ui/elements/assistant-thinking";
import { ConnectionCards } from "./connection-cards";
import {
  isDrivePreviewTool,
  isTimelineCoveredPart,
  isTimelineToolCall,
} from "@/components/assistant-ui/elements/session-timeline";
import { SessionTodoList } from "@/components/assistant-ui/elements/todo-list";
import { useLargePasteComposer, useHeldLargePastes } from "@/app/_components/large-paste";
import { ComposerModePicker } from "@/app/_components/mode-picker";
import { ComposerEphemeralToggle } from "@/app/_components/ephemeral-toggle";
import { ComposerModelPicker } from "@/app/_components/model-picker";
import { ComposerRemoteAgentPicker } from "@/app/_components/remote-agent-picker";
import { buildApprovalBrief } from "@/lib/chat/approval-brief";
import { markWebTurn } from "@/lib/chat/web-turn-trace";
import { tokenPassCapacityMessage } from "@/lib/billing/token-pass";
import { splitPasteBlocks } from "@/lib/chat/large-paste";
import { ThreadFollowupSuggestions } from "@/components/assistant-ui/elements/follow-up-suggestions.aui";
import { Image } from "@/components/assistant-ui/elements/image";
import { AssistantInlineText } from "@/components/json-render/chat-json-render";
import { copyableTextFromMessageText } from "@/lib/json-render/inline-spec";
import {
  CitationInteractionProvider,
  MessageSources,
  SourcePart,
} from "@/components/assistant-ui/elements/citation";
import { historyIndexes, remainingLegacyTurns, type LegacyTurn } from "./legacy-history";
import {
  archiveHistoryPath, archiveHistoryTurns, isHistoryCursor, mergeLegacyScrollback, newScrollbackTurns,
  nextArchiveCursor, readArchivePage, remainingScrollback, type ScrollbackTurn,
} from "@/lib/chat/archive-scrollback";
import type { TranscriptSeed } from "@/lib/chat/transcript";
import { displayTurns } from "@/lib/chat/offline-history";
import { MarkdownContent } from "./markdown-content";
import { SaveQuoteSelection } from "@/components/assistant-ui/elements/save-quote-selection";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui";
import { DELEGATION_TOOLS } from "@/components/assistant-ui/elements/task-card.aui";
import { TooltipIconButton } from "@/components/assistant-ui/elements/tooltip-icon-button";
import {
  BillingStopNotice,
  UsageLimitCard,
  useWebUsageLimit,
} from "@/components/billing/usage-limit-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { mono, threadText } from "@/components/assistant-ui/elements/surfaces";
import styles from "./conversation.module.css";
import {
  formatMessageDay,
  formatMessageTime,
  shouldShowDaySeparator,
} from "@/lib/chat/message-day";
import {
  ActionBarMorePrimitive,
  ActionBarPrimitive,
  ErrorPrimitive,
  AuiIf,
  type AssistantState,
  BranchPickerPrimitive,
  ComposerPrimitive,
  groupPartByType,
  INTERNAL,
  MessagePrimitive,
  ThreadPrimitive,
  type FileMessagePartComponent,
  type ImageMessagePartComponent,
  type TextMessagePartComponent,
  type ToolCallMessagePartComponent,
  unstable_useComposerInput,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import {
  ArrowDownIcon,
  SendIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  MicIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  StopIcon,
  XIcon,
} from "@/components/ui/icons";
import { CollapsibleTrigger } from "@/components/ui/collapsible";
import { useEveEvents, useEveSession } from "@assistant-ui/eve";
import { chatNeedsAuthorization } from "@/lib/chat/events";
import { cancellationNotice } from "@/lib/chat/turn-stop";
import type { SessionStreamEvent } from "eve/client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type FC,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

const emptySubscribe = () => () => {};
/** Day labels use the local calendar; wait for the client to avoid SSR mismatch. */
const useHydrated = () =>
  useSyncExternalStore(emptySubscribe, () => true, () => false);

const APPROVAL_OPTION_DEFAULT_LABELS: Record<string, string> = {
  "allow-once": "Allow",
  "allow-always": "Always allow",
  "reject-once": "Deny",
  "reject-always": "Always deny",
};

const isKnownApprovalKind = (kind: string) =>
  Object.hasOwn(APPROVAL_OPTION_DEFAULT_LABELS, kind);

type WaitingApprovalOption = {
  readonly id: string;
  readonly label: string;
  readonly kind?: string;
};

type PendingComposerApproval = {
  readonly messageIndex: number;
  readonly toolCallId: string;
  readonly approvalId: string;
  readonly prompt: string;
  readonly detail?: string;
  readonly options: readonly WaitingApprovalOption[];
  /** Options are local Approve/Cancel stand-ins; respond with approved boolean. */
  readonly syntheticOptions: boolean;
};

const TURN_BUSY_RE =
  /already processing a turn|turnPolicy:\s*"steer"/i;

function isTurnBusyError(cause: unknown): boolean {
  return cause instanceof Error && TURN_BUSY_RE.test(cause.message);
}

function approvalArgs(
  args: unknown,
): Record<string, unknown> | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return args as Record<string, unknown>;
}

function getPendingComposerApproval(
  s: AssistantState,
): PendingComposerApproval | null {
  const messages = s.thread.messages;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "assistant") continue;
    // Keep scanning incomplete messages: a stop/error mid-park can flip
    // status while the approval part is still open, and skipping here was
    // leaving a buttonless "waiting" banner with no Approve/Cancel.

    for (const part of message.parts) {
      if (part.type !== "tool-call" || !part.approval) continue;
      if (
        part.approval.approved !== undefined ||
        part.approval.resolution !== undefined
      ) {
        continue;
      }
      // Free-form questions stay in the in-thread ToolFallback UI.
      if (part.approval.display === "text") continue;

      const declared = part.approval.options;
      const syntheticOptions = !declared || declared.length === 0;
      const options: WaitingApprovalOption[] = syntheticOptions
        ? [
            { id: "approve", label: "Approve" },
            { id: "cancel", label: "Cancel" },
          ]
        : declared.map((option) => ({
            id: option.id,
            label:
              option.label ??
              (isKnownApprovalKind(option.kind)
                ? APPROVAL_OPTION_DEFAULT_LABELS[option.kind]
                : undefined) ??
              option.id,
            kind: option.kind,
          }));

      const brief = buildApprovalBrief({
        toolName: part.toolName,
        prompt:
          part.approval.prompt?.trim() ||
          `Approve tool call: ${part.toolName}`,
        input: approvalArgs(part.args),
      });
      return {
        messageIndex: index,
        toolCallId: part.toolCallId,
        approvalId: part.approval.id,
        prompt: brief.headline,
        ...(brief.detail ? { detail: brief.detail } : {}),
        options,
        syntheticOptions,
      };
    }
  }
  return null;
}

/** Primitive snapshot for useAuiState — returning a fresh object each call loops. */
function getPendingComposerApprovalKey(s: AssistantState): string {
  const pending = getPendingComposerApproval(s);
  return pending ? JSON.stringify(pending) : "";
}

function parsePendingComposerApproval(
  key: string,
): PendingComposerApproval | null {
  if (!key) return null;
  return JSON.parse(key) as PendingComposerApproval;
}

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart;

/**
 * Optional component overrides for the thread. `AssistantMessage` and
 * `Welcome` replace whole sections; the remaining slots override how the
 * assistant message renders tool calls and part groups. Tool UIs registered
 * by name (toolkit `render`, `useAssistantDataUI`) take precedence over
 * `ToolFallback`.
 */
export type ThreadComponents = {
  AssistantMessage?: ComponentType | undefined;
  Welcome?: ComponentType<{ showPearl: boolean }> | undefined;
  ToolFallback?: ToolCallMessagePartComponent | undefined;
  TaskGroup?:
    | ComponentType<{ group: ThreadGroupPart }>
    | undefined;
};

export type ThreadProps = {
  components?: ThreadComponents | undefined;
  showPearl?: boolean | undefined;
  autoFocus?: boolean | undefined;
  legacyTurns?: readonly LegacyTurn[];
  history?: { chatId: string; before: number; archiveBefore?: number | null; replayIds?: TranscriptSeed["replayIds"] };
  onTyping?: () => void;
  /** Written into the composer once. Does not send. */
  composerDraft?: string | null;
  onComposerDraftApplied?: () => void;
};

const EMPTY_COMPONENTS: ThreadComponents = {};

const ThreadComponentsContext = createContext<ThreadComponents & {
  showPearl: boolean;
  liveUserId?: string | undefined;
}>({ showPearl: false });

// Startup exposes a loading placeholder thread; treat it as a new chat so
// the composer docks to the bottom like an active thread.
const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  (!s.thread.isLoading || s.threads.isLoading);

// A switched thread that is still fetching its history: skeleton, not welcome.
const isHistoryLoadingView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  s.thread.isLoading &&
  !s.thread.isDisabled &&
  !s.threads.isLoading;

const ThreadHistorySkeleton: FC = () => (
  <div
    data-slot="aui_thread-history-skeleton"
    role="status"
    className="animate-in fade-in fill-mode-both flex flex-col gap-y-6 [animation-delay:150ms] [animation-duration:200ms]"
  >
    <span className="sr-only">Loading conversation</span>
    <Skeleton className="ml-auto h-9 w-2/5 rounded-xl motion-reduce:animate-none" />
    <div className="flex flex-col gap-y-2">
      <Skeleton className="h-4 w-11/12 motion-reduce:animate-none" />
      <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
      <Skeleton className="h-4 w-3/5 motion-reduce:animate-none" />
    </div>
    <Skeleton className="ml-auto h-9 w-1/3 rounded-xl motion-reduce:animate-none" />
    <div className="flex flex-col gap-y-2">
      <Skeleton className="h-4 w-10/12 motion-reduce:animate-none" />
      <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
    </div>
  </div>
);

export const Thread: FC<ThreadProps> = ({
  components = EMPTY_COMPONENTS,
  showPearl = false,
  autoFocus = true,
  legacyTurns,
  history,
  onTyping,
  composerDraft = null,
  onComposerDraftApplied,
}) => {
  // eve preserves the submitted user id after replacing its optimistic metadata.
  // A resumed running snapshot alone must never arm a response animation.
  const submittedId = useAuiState((s) => {
    const messages = s.thread.messages;
    const user = messages.at(messages.at(-1)?.role === "assistant" ? -2 : -1);
    return user?.role === "user" && user.metadata.custom.optimistic &&
      user.metadata.custom.status === "submitted" ? user.id : undefined;
  });
  const [liveUserId, setLiveUserId] = useState<string>();
  if (submittedId && submittedId !== liveUserId) setLiveUserId(submittedId);
  const slots = useMemo(() => ({ ...components, showPearl, liveUserId }),
    [components, showPearl, liveUserId]);
  return (
    <ThreadComponentsContext.Provider value={slots}>
      <ThreadRoot
        autoFocus={autoFocus}
        composerDraft={composerDraft}
        history={history}
        legacyTurns={legacyTurns}
        onComposerDraftApplied={onComposerDraftApplied}
        onTyping={onTyping}
      />
    </ThreadComponentsContext.Provider>
  );
};

const userBubble = cn(
  threadText,
  "rounded-[1.25rem] bg-[#e5f5fe] px-4 py-2.5 text-foreground wrap-break-word dark:bg-sky-950",
);

const LegacyBubble: FC<Pick<LegacyTurn, "role" | "text">> = ({ role, text }) =>
  role === "user" ? (
    <div
      data-role="user"
      className={cn(userBubble, "ms-auto max-w-[85%] whitespace-pre-wrap")}
    >
      {text}
    </div>
  ) : (
    <div data-role="assistant" className={cn(threadText, "wrap-break-word")}>
      <MarkdownContent text={text} />
    </div>
  );

const LegacyHistory: FC<{ turns: readonly LegacyTurn[]; history?: ThreadProps["history"] }> = ({ turns, history }) => {
  const messages = useAuiState((s) => s.thread.messages);
  const events = useEveEvents();
  const sessionId = useEveSession()?.sessionId;
  const [older, setOlder] = useState<readonly ScrollbackTurn[]>([]);
  const [legacyOlder, setLegacyOlder] = useState<readonly ScrollbackTurn[]>([]);
  const [before, setBefore] = useState(history?.before ?? 0);
  const [archiveProgress, setArchiveProgress] = useState<number | null>();
  const archiveBefore = archiveProgress === undefined ? history?.archiveBefore : archiveProgress;
  const hasOlder = isHistoryCursor(archiveBefore) || isHistoryCursor(before);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const flight = useRef<AbortController | null>(null);
  const edge = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ node: Element; top: number } | null>(null);
  const all = useMemo(() => mergeLegacyScrollback(legacyOlder, [...older, ...newScrollbackTurns(turns, older)]),
    [legacyOlder, older, turns]);
  const remaining = remainingLegacyTurns(
    remainingScrollback(all, events, sessionId, history?.replayIds), messages,
  );
  useEffect(() => () => { flight.current?.abort(); }, []);
  useLayoutEffect(() => {
    const held = anchor.current;
    anchor.current = null;
    if (!held?.node.isConnected) return;
    const viewport = held.node.closest('[data-slot="aui_thread-viewport"]');
    viewport?.scrollBy({ top: held.node.getBoundingClientRect().top - held.top, behavior: "instant" });
  }, [older, legacyOlder]);

  const chatId = history?.chatId;
  const load = useCallback(async () => {
    if (!hasOlder || !chatId || flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      let saved = archiveBefore;
      let legacy = before;
      const { signal } = controller;
      for (let skips = 0; skips < 4; skips += 1) {
        let rows: readonly ScrollbackTurn[];
        let fromArchive = false;
        if (isHistoryCursor(saved)) {
          fromArchive = true;
          const cursor = saved;
          const response = await fetch(archiveHistoryPath(chatId, cursor), { signal });
          if (!response.ok && response.status !== 404) throw new Error("History unavailable");
          const page = response.ok ? readArchivePage(await response.json()) : null;
          if (signal.aborted) return;
          saved = page ? nextArchiveCursor(page, cursor) : null;
          setArchiveProgress(saved);
          rows = page ? archiveHistoryTurns(page) : [];
        } else if (isHistoryCursor(legacy)) {
          const response = await fetch(`/api/chats/${encodeURIComponent(chatId)}?beforeIndex=${legacy}`, { signal });
          if (!response.ok) throw new Error("History unavailable");
          const { history: page } = await response.json();
          if (signal.aborted) return;
          legacy = page?.hasOlder && isHistoryCursor(page.nextBeforeIndex) && page.nextBeforeIndex < legacy
            ? page.nextBeforeIndex : 0;
          setBefore(legacy);
          rows = displayTurns(page?.turns);
        } else break;

        const fresh = newScrollbackTurns(rows, all);
        if (!fresh.length) continue;
        // Hold the first existing message (or live group) in place.
        const node = edge.current?.nextElementSibling ?? edge.current?.parentElement?.nextElementSibling;
        if (node) anchor.current = { node, top: node.getBoundingClientRect().top };
        (fromArchive ? setOlder : setLegacyOlder)(previous => [...fresh, ...previous]);
        break;
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      flight.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [all, archiveBefore, before, chatId, hasOlder]);
  useEffect(() => {
    const viewport = edge.current?.closest('[data-slot="aui_thread-viewport"]');
    if (!hasOlder || !viewport) return;
    const scroll = () => { if (!failed && viewport.scrollTop < 80) void load(); };
    viewport.addEventListener("scroll", scroll, { passive: true });
    return () => viewport.removeEventListener("scroll", scroll);
  }, [hasOlder, failed, load]);
  if (!remaining.length && !hasOlder) return null;
  return (
    <div data-slot="aui_legacy-history" className={cn(styles.conversation, "mb-6 flex flex-col gap-y-6 px-1 sm:px-2")}>
      <div ref={edge} hidden={!hasOlder} className="text-muted-foreground text-center text-sm">
        <button type="button" disabled={loading} onClick={() => void load()}>
          {loading ? "Loading…" : failed ? "Retry loading earlier messages" : "Load earlier messages"}
        </button>
      </div>
      {remaining.map((turn) => <LegacyBubble key={turn.id} role={turn.role} text={turn.text} />)}
    </div>
  );
};

const ThreadRoot: FC<ThreadProps> = ({
  autoFocus = true,
  legacyTurns,
  history,
  onTyping,
  composerDraft = null,
  onComposerDraftApplied,
}) => {
  const { Welcome, showPearl } = useContext(ThreadComponentsContext);
  const usageLimit = useWebUsageLimit();

  return (
    <ThreadPrimitive.Root
      className="aui-root aui-thread-root bg-background @container flex h-full flex-col"
      style={{
        ["--thread-max-width" as string]: "44rem",
        ["--composer-bg" as string]: "var(--color-card)",
        ["--composer-radius" as string]: "1.5rem",
        ["--composer-padding" as string]: "8px",
      }}
    >
      <ThreadPrimitive.Viewport
        autoScroll={false}
        scrollToBottomOnInitialize={false}
        scrollToBottomOnRunStart={false}
        data-slot="aui_thread-viewport"
        className="relative flex flex-1 flex-col overflow-x-auto overflow-y-scroll bg-[#fdfdfd] dark:bg-background"
      >
        <div className="mx-auto flex w-full max-w-(--thread-max-width) flex-1 flex-col px-4 pt-[var(--chat-chrome-height)]">
          {Welcome && !legacyTurns?.length && !isHistoryCursor(history?.archiveBefore) ? (
            <AuiIf condition={isNewChatView}>
              <Welcome showPearl={showPearl} />
            </AuiIf>
          ) : null}
          <AuiIf condition={isHistoryLoadingView}>
            <ThreadHistorySkeleton />
          </AuiIf>

          {legacyTurns?.length || history?.before || isHistoryCursor(history?.archiveBefore) ? (
            <LegacyHistory key={history?.chatId} turns={legacyTurns ?? []} history={history} />
          ) : null}

          <ThreadMessages />

          <ThreadPrimitive.ViewportFooter
            className={cn(
              // Same dock mode empty and non-empty so the first send does not
              // jump from mt-auto-only to sticky.
              "aui-thread-viewport-footer bg-background sticky bottom-0 mt-auto flex flex-col gap-4 overflow-visible rounded-t-(--composer-radius) pb-4 md:pb-6",
            )}
          >
            <ThreadScrollToBottom />
            <ThreadFollowupSuggestions />
            <WaitingActionDock />
            {usageLimit.prompt ? (
              <UsageLimitCard
                prompt={usageLimit.prompt}
                pending={usageLimit.pending}
                error={usageLimit.error}
                onUpgrade={() => void usageLimit.upgrade()}
                onRaiseCap={(nextCapCents) => void usageLimit.raise(nextCapCents)}
                onEnableExtended={() => void usageLimit.enableExtended()}
                onBuyPack={(lookupKey) => void usageLimit.buyPack(lookupKey)}
              />
            ) : usageLimit.sendBlocked && usageLimit.stopMessage ? (
              <BillingStopNotice message={usageLimit.stopMessage} />
            ) : null}
            <CancelledTurnNotice billing={usageLimit.status} billingOwnsNotice={
              usageLimit.prompt != null ||
              (usageLimit.sendBlocked && Boolean(usageLimit.stopMessage))
            } />
            <ComposerDraft text={composerDraft} onApplied={onComposerDraftApplied} />
            <Composer
              autoFocus={autoFocus}
              onTyping={onTyping}
              limitBlocked={usageLimit.prompt != null || usageLimit.sendBlocked}
              limitBlockedReason={
                usageLimit.stopMessage ??
                (usageLimit.prompt ? "You’ve reached your usage limit" : undefined)
              }
            />
          </ThreadPrimitive.ViewportFooter>
        </div>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
};

// The built-in top anchor smooth-scrolls *any* running turn, including
// resumed history. Only a local eve submission should move this viewport.
const ThreadMessages: FC = () => {
  const group = useRef<HTMLDivElement>(null);
  const hasMessages = useAuiState((s) => s.thread.messages.length > 0);
  useLayoutEffect(() => {
    // The library's initial scroll intent persists until the viewport first
    // overflows. Position history once so a short first turn is free to grow
    // without dragging its prompt off screen when a gallery arrives.
    const viewport = group.current?.closest('[data-slot="aui_thread-viewport"]');
    if (hasMessages && viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [hasMessages]);
  const userId = useAuiState((s) => {
    const messages = s.thread.messages;
    const user = messages.at(messages.at(-1)?.role === "assistant" ? -2 : -1);
    return user?.role === "user" ? user.id : undefined;
  });
  const aui = useAui();
  useLayoutEffect(() => {
    const list = group.current;
    const column = list?.parentElement;
    const viewport = column?.parentElement;
    const footer = list?.nextElementSibling;
    if (!userId || !list || !column || !viewport || !footer) return;
    const user = aui.thread.getState().messages.findLast((m) => m.id === userId);
    if (!user?.metadata.custom.optimistic || user.metadata.custom.status !== "submitted") return;
    const anchor = list.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(userId)}"]`);
    if (!anchor) return;

    // Reserve the viewport below the prompt, not below the growing answer.
    // Changes to status, prose and media consume this space without scrolling.
    const reserve = () => {
      const inset = parseFloat(getComputedStyle(column).paddingTop);
      const bottom = footer.clientHeight + parseFloat(getComputedStyle(list).marginBottom);
      const em = parseFloat(getComputedStyle(anchor).fontSize);
      const clamp = anchor.offsetHeight > 10 * em ? anchor.offsetHeight - 6 * em : 0;
      const top = anchor.offsetTop + clamp - inset;
      list.style.minHeight = `${Math.max(0, top + viewport.clientHeight - bottom)}px`;
      return list.offsetTop + top;
    };
    const top = reserve();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (Math.abs(viewport.scrollTop - top) > 1) {
      viewport.scrollTo({ top, behavior: reduced ? "instant" : "smooth" });
    } else if (!reduced) {
      anchor.animate([{ transform: "translateY(14px)" }, { transform: "none" }], {
        duration: 220,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
    }
    const observer = new ResizeObserver(reserve);
    observer.observe(viewport);
    observer.observe(footer);
    observer.observe(anchor);
    return () => {
      observer.disconnect();
      list.style.removeProperty("min-height");
    };
  }, [aui, userId]);

  return (
    <div
      ref={group}
      data-slot="aui_message-group"
      className={cn(styles.conversation, "relative mb-14 flex flex-col gap-y-6 px-1 empty:hidden sm:px-2")}
    >
      <ThreadPrimitive.Messages>
        {() => <ThreadMessage />}
      </ThreadPrimitive.Messages>
    </div>
  );
};

// eve delivers background-task notifications as user messages with stable
// prefixes (tasks/steps.js formatTaskNotification). Hide them from the
// transcript and from day-boundary walking.
const TASK_NOTIFICATION_PATTERN =
  /^Background task task_[a-z0-9]+( \([^)]*\))?( is completed| failed| is cancelled| needs input| update:| needs authorization)?/i;

function isHiddenThreadMessage(message: {
  readonly role: string;
  readonly parts?: readonly { readonly type: string; readonly text?: string }[];
  readonly content?: readonly { readonly type: string; readonly text?: string }[];
}): boolean {
  if (message.role !== "user") return false;
  const parts = message.parts ?? message.content ?? [];
  return parts.some(
    (part) =>
      part.type === "text" &&
      TASK_NOTIFICATION_PATTERN.test(part.text ?? ""),
  );
}

const MessageDayRule: FC = () => {
  const hydrated = useHydrated();
  const label = useAuiState((s) => {
    if (isHiddenThreadMessage(s.message)) return null;
    const current = s.message.createdAt;
    let previous: Date | undefined;
    for (let i = s.message.index - 1; i >= 0; i -= 1) {
      const earlier = s.thread.messages[i];
      if (!earlier || isHiddenThreadMessage(earlier)) continue;
      previous = earlier.createdAt;
      break;
    }
    if (!shouldShowDaySeparator(current, previous)) return null;
    return formatMessageDay(current);
  });
  if (!hydrated || !label) return null;
  return (
    <div
      data-slot="aui_message-day-rule"
      className="flex items-center gap-2.5 py-1"
    >
      <span className="bg-foreground/[0.08] h-px flex-1" />
      <span className={cn(mono, "text-muted-foreground")}>{label}</span>
      <span className="bg-foreground/[0.08] h-px flex-1" />
    </div>
  );
};

const MessageTime: FC<{ className?: string }> = ({ className }) => {
  const time = useAuiState((s) => {
    if (isHiddenThreadMessage(s.message)) return null;
    const at = s.message.createdAt;
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) return null;
    return formatMessageTime(at);
  });
  if (!time) return null;
  return (
    <span
      data-slot="aui_message-time"
      className={cn(
        mono,
        "text-foreground/0 group-hover:text-foreground/30 group-focus-within:text-foreground/30 shrink-0 tabular-nums transition-colors",
        className,
      )}
    >
      {time}
    </span>
  );
};

const ThreadMessage: FC = () => {
  const { AssistantMessage: AssistantMessageComponent = AssistantMessage } =
    useContext(ThreadComponentsContext);
  const role = useAuiState((s) => s.message.role);
  const isEditing = useAuiState((s) => s.message.composer.isEditing);
  const importedText = useAuiState((s) => {
    const id = s.message.metadata.custom.historyId;
    if (typeof id !== "string") return null;
    if (historyIndexes(s.thread.messages).get(id) !== s.message.index) return "";
    return s.message.parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("");
  });
  if (importedText !== null) {
    return importedText && role !== "system"
      ? <LegacyBubble role={role} text={importedText} />
      : null;
  }

  const body = isEditing ? (
    <EditComposer />
  ) : role === "user" ? (
    <UserMessage />
  ) : (
    <AssistantMessageComponent />
  );

  return (
    <>
      <MessageDayRule />
      {body}
    </>
  );
};

const ThreadScrollToBottom: FC = () => {
  return (
    <ThreadPrimitive.ScrollToBottom asChild>
      <TooltipIconButton
        tooltip="Scroll to bottom"
        variant="outline"
        className="aui-thread-scroll-to-bottom dark:border-border dark:bg-background dark:hover:bg-accent absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
};

const WaitingActionDock: FC = () => {
  const aui = useAui();
  // Select a string key: a fresh object from useAuiState trips React's
  // getSnapshot caching check and infinite-loops the render.
  const pendingKey = useAuiState(getPendingComposerApprovalKey);
  const pending = useMemo(
    () => parsePendingComposerApproval(pendingKey),
    [pendingKey],
  );
  const events = useEveEvents();
  // Only authorization parks use the text-only fallback. Orphaned
  // `input.requested` after a cancelled tool approval must not leave a
  // buttonless "Waiting for your confirmation" card.
  const needsAuthorization = chatNeedsAuthorization(
    events as readonly SessionStreamEvent[],
  );

  if (pending) {
    return (
      <WaitingActionCard
        kind="approval"
        title="The agent is paused until you respond."
        prompt={pending.prompt}
        detail={pending.detail}
        options={pending.options}
        onRespond={async (optionId) => {
          const sendApproval = async () => {
            const part = aui.thread
              .message({ index: pending.messageIndex })
              .part({ toolCallId: pending.toolCallId });
            if (pending.syntheticOptions) {
              await part.respondToToolApproval({
                approved: optionId === "approve",
              });
              return;
            }
            const option = pending.options.find(
              (entry) => entry.id === optionId,
            );
            if (option?.kind && isKnownApprovalKind(option.kind)) {
              await part.respondToToolApproval({ optionId });
              return;
            }
            await part.respondToToolApproval({
              optionId,
              approved: true,
            });
          };

          try {
            await sendApproval();
          } catch (cause) {
            // A click while the park is still streaming (or a second click
            // after the first already resumed the turn) hits eve's steer
            // gate. Wait for the active turn to settle, then retry once.
            if (!isTurnBusyError(cause)) throw cause;
            await waitForThreadIdle(aui);
            await sendApproval();
          }
        }}
      />
    );
  }

  if (needsAuthorization) {
    return (
      <WaitingActionCard
        kind="authorization"
        title="The agent is paused on a question or approval above — reply to continue."
      />
    );
  }

  return null;
};

async function waitForThreadIdle(
  aui: ReturnType<typeof useAui>,
  timeoutMs = 15_000,
): Promise<void> {
  if (!aui.thread.getState().isRunning) return;
  const runtime = aui.thread.__internal_getRuntime?.();
  if (runtime) {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        unsubscribe();
        reject(
          new Error(
            "Timed out waiting for the agent to pause before recording your approval.",
          ),
        );
      }, timeoutMs);
      const unsubscribe = runtime.subscribe(() => {
        if (runtime.getState().isRunning) return;
        window.clearTimeout(timer);
        unsubscribe();
        resolve();
      });
    });
    return;
  }
  const started = Date.now();
  while (aui.thread.getState().isRunning) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        "Timed out waiting for the agent to pause before recording your approval.",
      );
    }
    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
}

const WaitingActionCard: FC<{
  readonly kind: "authorization" | "approval";
  readonly title: string;
  readonly prompt?: string;
  readonly detail?: string;
  readonly options?: readonly WaitingApprovalOption[];
  readonly onRespond?: (optionId: string) => void | Promise<void>;
}> = ({ kind, title, prompt, detail, options, onRespond }) => {
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const respond = (optionId: string) => {
    if (submittingRef.current || !onRespond) return;
    submittingRef.current = true;
    setSubmitting(optionId);
    setError(null);
    void (async () => {
      try {
        await onRespond(optionId);
        if (kind === "approval") {
          const denied = /deny|cancel|reject|skip/i.test(optionId);
          void import("posthog-js").then(({ default: posthog }) => {
            posthog.capture(denied ? "approval_denied" : "approval_granted");
          });
        }
        // Keep the control retryable if the approval remains visible.
        submittingRef.current = false;
        setSubmitting(null);
      } catch (cause) {
        submittingRef.current = false;
        setSubmitting(null);
        setError(
          isTurnBusyError(cause)
            ? "The agent was still working — try Approve again."
            : cause instanceof Error
              ? cause.message
              : String(cause),
        );
      }
    })();
  };

  return (
    <div
      data-slot="aui_waiting-action-card"
      role="alert"
      className="animate-in fade-in slide-in-from-bottom-2 border-border/70 bg-card mb-0 overflow-hidden rounded-2xl border px-3.5 py-3 shadow-sm duration-200"
    >
      <div className="flex flex-col gap-1.5">
        <p className="text-muted-foreground text-sm">
          <span className="text-foreground font-medium">
            Waiting for your confirmation.{" "}
          </span>
          {title}
        </p>
        {prompt ? (
          <p className="text-foreground text-sm leading-snug font-medium">
            {prompt}
          </p>
        ) : null}
        {detail ? (
          <pre className="text-muted-foreground max-h-48 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-snug">
            {detail}
          </pre>
        ) : null}
      </div>
      {kind === "approval" && options && options.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {options.map((option, index) => {
            const primary = index === 0;
            return (
              <Button
                key={option.id}
                type="button"
                size="sm"
                variant={primary ? "default" : "outline"}
                className="h-9 rounded-full px-4"
                disabled={submitting !== null}
                onClick={() => respond(option.id)}
              >
                {submitting === option.id ? "…" : option.label}
              </Button>
            );
          })}
        </div>
      ) : null}
      {error ? (
        <p className="text-destructive mt-2 text-xs" role="status">
          {error}
        </p>
      ) : null}
    </div>
  );
};

function ComposerDraft({
  onApplied,
  text,
}: {
  readonly text: string | null;
  readonly onApplied?: () => void;
}) {
  const { setText } = unstable_useComposerInput();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    const draft = text?.trim() ?? "";
    if (!draft || applied.current === draft) return;
    applied.current = draft;
    setText(draft);
    onApplied?.();
  }, [onApplied, setText, text]);
  return null;
}

const Composer: FC<{
  autoFocus: boolean;
  onTyping?: () => void;
  limitBlocked?: boolean;
  limitBlockedReason?: string;
}> = ({ autoFocus, onTyping, limitBlocked = false, limitBlockedReason }) => {
  const { onComposerPaste } = useLargePasteComposer();
  const composerBlocked = useAuiState((s) => s.thread.isLoading);
  const sendBlocked = composerBlocked || limitBlocked;

  const blockSendKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
      return;
    }
    if (sendBlocked) event.preventDefault();
  };

  return (
    <ComposerPrimitive.Root className="aui-composer-root relative flex w-full flex-col">
      <ComposerPrimitive.AttachmentDropzone asChild>
        <div
          data-slot="aui_composer-shell"
          className="border-border/60 data-[dragging=true]:border-ring focus-within:border-border dark:border-muted-foreground/15 dark:focus-within:border-muted-foreground/30 flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) transition-[border-color] data-[dragging=true]:border-dashed data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]"
        >
          <ComposerAttachments />
          <PasteAttachments />
          <ComposerPrimitive.Input
            placeholder="Ask Pearl"
            className="aui-composer-input caret-primary placeholder:text-muted-foreground/60 max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-1 text-base leading-6 outline-none"
            rows={1}
            autoFocus={autoFocus}
            enterKeyHint="send"
            aria-label="Message input"
            onPaste={onComposerPaste}
            onKeyDown={blockSendKeys}
            onInput={(event) => {
              if (!onTyping || sendBlocked || !event.isTrusted) return;
              const input = event.nativeEvent as InputEvent;
              if (
                (input.inputType === "insertText" || input.inputType === "insertCompositionText") &&
                event.currentTarget === document.activeElement &&
                event.currentTarget.value.trim()
              ) onTyping();
            }}
          />
          <ComposerAction
            sendBlocked={sendBlocked}
            limitBlocked={limitBlocked}
            limitBlockedReason={limitBlockedReason}
          />
        </div>
      </ComposerPrimitive.AttachmentDropzone>
    </ComposerPrimitive.Root>
  );
};

const ComposerAction: FC<{
  sendBlocked: boolean;
  limitBlocked?: boolean;
  limitBlockedReason?: string;
}> = ({
  sendBlocked,
  limitBlocked = false,
  limitBlockedReason,
}) => {
  return (
    <div className="aui-composer-action-wrapper relative flex items-center justify-between">
      <div className="flex items-center gap-1">
        <ComposerAddAttachment />
        <ComposerModePicker />
        <ComposerEphemeralToggle />
        <ComposerModelPicker />
        <ComposerRemoteAgentPicker />
      </div>
      <div className="flex items-center gap-1.5">
        <AuiIf condition={(s) => s.thread.capabilities.dictation}>
          <AuiIf condition={(s) => s.composer.dictation == null}>
            <ComposerPrimitive.Dictate asChild>
              <TooltipIconButton
                tooltip="Voice input"
                side="bottom"
                type="button"
                variant="ghost"
                size="icon"
                className="aui-composer-dictate text-muted-foreground hover:text-foreground size-7 rounded-full"
                aria-label="Start voice input"
              >
                <MicIcon className="aui-composer-dictate-icon size-4" />
              </TooltipIconButton>
            </ComposerPrimitive.Dictate>
          </AuiIf>
          <AuiIf condition={(s) => s.composer.dictation != null}>
            <ComposerPrimitive.StopDictation asChild>
              <TooltipIconButton
                tooltip="Stop dictation"
                side="bottom"
                type="button"
                variant="ghost"
                size="icon"
                className="aui-composer-stop-dictation text-destructive size-7 rounded-full"
                aria-label="Stop voice input"
              >
                <StopIcon className="aui-composer-stop-dictation-icon size-3.5 animate-pulse fill-current" />
              </TooltipIconButton>
            </ComposerPrimitive.StopDictation>
          </AuiIf>
        </AuiIf>
        <AuiIf condition={(s) => !s.thread.isRunning}>
          {sendBlocked ? (
            <TooltipIconButton
              tooltip={
                limitBlocked
                  ? (limitBlockedReason ?? "You’ve reached your usage limit")
                  : "Wait for the conversation to resume"
              }
              side="bottom"
              type="button"
              variant="default"
              size="icon"
              className="aui-composer-send size-7 rounded-full"
              aria-label="Send message"
              disabled
            >
              <SendIcon className="aui-composer-send-icon size-4" />
            </TooltipIconButton>
          ) : (
            <ComposerPrimitive.Send asChild>
              <TooltipIconButton
                tooltip="Send message"
                side="bottom"
                type="button"
                variant="default"
                size="icon"
                className="aui-composer-send size-7 rounded-full"
                aria-label="Send message"
              >
                <SendIcon className="aui-composer-send-icon size-4" />
              </TooltipIconButton>
            </ComposerPrimitive.Send>
          )}
        </AuiIf>
        <AuiIf condition={(s) => s.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <Button
              type="button"
              variant="default"
              size="icon"
              className="aui-composer-cancel size-7 rounded-full"
              aria-label="Stop generating"
            >
              <StopIcon className="aui-composer-cancel-icon size-3.5 fill-current" />
            </Button>
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </div>
  );
};

function CancelledTurnNotice({
  billing,
  billingOwnsNotice,
}: {
  readonly billing?: {
    readonly allowed?: boolean;
    readonly message?: string | null;
  } | null;
  readonly billingOwnsNotice?: boolean;
}) {
  const events = useEveEvents();
  const running = useAuiState((s) => s.thread.isRunning);
  const last = useAuiState((s) => s.thread.messages.at(-1));
  const aui = useAui();
  const notice = cancellationNotice(events, billing);
  if (running || !notice || last?.role !== "user") return null;
  if (billingOwnsNotice && billing?.allowed === false) return null;
  const text = last.parts
    ?.filter((part) => part.type === "text")
    .map((part) => ("text" in part ? part.text : ""))
    .join("\n")
    .trim();
  return (
    <div role="status" className="text-muted-foreground flex items-center gap-3 px-1 text-sm">
      <p>{notice.text}</p>
      {notice.retry && text ? (
        <button
          type="button"
          className="text-foreground shrink-0 rounded-full px-2.5 py-1 text-xs font-medium"
          onClick={() => aui.thread.append(text)}
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

const MessageError: FC = () => {
  const retrying = useAuiState((s) => s.thread.isRunning);
  const rawError = useAuiState((s) => {
    const status = s.message.status;
    return status?.type === "incomplete" && status.reason === "error"
      ? status.error
      : undefined;
  });
  const capacityMessage = tokenPassCapacityMessage(rawError);
  // The retryable content: the parent user message's text, re-sent as a new
  // turn on the parked session.
  const parentText = useAuiState((s) => {
    const parentId = s.message.parentId;
    if (!parentId) return undefined;
    const parent = s.thread.messages?.find((m) => m.id === parentId);
    const text = parent?.parts
      ?.filter((p) => p.type === "text")
      .map((p) => ("text" in p ? p.text : ""))
      .join("\n")
      .trim();
    return text || undefined;
  });
  const aui = useAui();

  return (
    <MessagePrimitive.Error>
      {retrying ? (
        <div
          role="status"
          data-slot="message-error-retrying"
          className="text-muted-foreground flex items-center gap-2 py-1 text-[13.5px]"
        >
          <RefreshCwIcon className="size-3.5 shrink-0 animate-spin" />
          <span className="shimmer motion-reduce:animate-none">Retrying</span>
        </div>
      ) : (
        <ErrorPrimitive.Root className="border-red-500/20 bg-red-500/[0.06] flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm dark:bg-red-500/10">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-red-500/80" />
          {capacityMessage ? (
            <span className="text-red-600 dark:text-red-400">
              {capacityMessage}
            </span>
          ) : (
            <ErrorPrimitive.Message className="text-red-600 dark:text-red-400" />
          )}
          {capacityMessage ? (
            <Link
              href="/billing"
              className="text-red-600 hover:bg-red-500/10 dark:text-red-400 ms-auto shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
            >
              View upgrade
            </Link>
          ) : parentText ? (
            <button
              type="button"
              data-slot="message-error-retry"
              title="Resend the last message"
              onClick={() => aui.thread.append(parentText)}
              className="text-red-600 hover:bg-red-500/10 dark:text-red-400 ms-auto flex shrink-0 items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
            >
              <RefreshCwIcon className="size-3" />
              Retry
            </button>
          ) : null}
        </ErrorPrimitive.Root>
      )}
    </MessagePrimitive.Error>
  );
};

const AssistantMessage: FC = () => {
  const {
    ToolFallback: ToolFallbackComponent = ToolFallback,
    TaskGroup,
    showPearl,
    liveUserId,
  } = useContext(ThreadComponentsContext);

  const messageParts = useAuiState((s) => s.message.parts);
  // A parked HITL tool must leave the timeline so ToolFallback mounts
  // Allow/Deny. Settled timeline tools collapse into the session timeline.
  const isTimelineCovered = (index: number) =>
    isTimelineCoveredPart(messageParts[index]);

  const messageId = useAuiState((s) => s.message.id);
  const latest = useAuiState((s) => s.message.isLast && s.message.role === "assistant");
  const live = useAuiState((s) => !!liveUserId && !s.thread.isLoading &&
    s.thread.messages[s.message.index - 1]?.id === liveUserId);

  return (
    <MessagePrimitive.Root
      id={messageId ? `quote-${messageId}` : undefined}
      data-slot="aui_assistant-message-root"
      data-role="assistant"
      className={cn(
        "group relative [contain-intrinsic-size:auto_200px] [content-visibility:auto]",
        // Reserve the same gutter after the next turn takes over the character.
        showPearl && "-ms-2 ps-9",
      )}
    >
      <CitationInteractionProvider>
        <div
          data-slot="aui_assistant-message-content"
          className={cn(threadText, "text-foreground flex flex-col gap-4 wrap-break-word")}
        >
          <AssistantThinking showPearl={showPearl && latest} live={live} />
          <SessionTodoList />
          <SaveQuoteSelection>
            <MessagePrimitive.GroupedParts
              groupBy={groupPartByType({
                reasoning: ["group-chainOfThought", "group-reasoning"],
                "tool-call": ["group-chainOfThought", "group-tool"],
                "standalone-tool-call": [],
              })}
            >
              {({ part, children }) => {
                switch (part.type) {
                  case "group-standalone-tool-call":
                    // Adjacent standalone tool parts (write_file + edit_file)
                    // coalesce into this group; render them inline in order.
                    return <>{children}</>;
                  case "group-chainOfThought":
                    // Reasoning and timeline-covered tool steps render nothing
                    // here; a chain only shows children when it holds something
                    // the timeline does not summarize (a delegated task card).
                    if (part.indices.every(isTimelineCovered)) return null;
                    return <>{children}</>;
                  case "group-tool": {
                    if (part.indices.every(isTimelineCovered)) {
                      // Every tool in the group is summarized by the timeline.
                      return null;
                    }
                    const groupParts = part.indices.map(
                      (index) => messageParts[index],
                    );
                    const isDelegationGroup =
                      groupParts.length > 0 &&
                      groupParts.every(
                        (groupPart) =>
                          groupPart?.type === "tool-call" &&
                          DELEGATION_TOOLS.has(groupPart.toolName),
                      );
                    if (isDelegationGroup) {
                      // Delegated tasks render as task cards (docs:
                      // elements/task-card) instead of a tool group.
                      if (TaskGroup) return <TaskGroup group={part} />;
                      return null;
                    }
                    // Approvals and other non-timeline tools render inline.
                    return <>{children}</>;
                  }
                  case "group-reasoning":
                    // Reasoning is summarized by the timeline.
                    return null;
                  case "text":
                    return <AssistantInlineText />;
                  case "source":
                    return <SourcePart />;
                  case "reasoning":
                    // Summarized by the timeline.
                    return null;
                  case "tool-call":
                    if (part.toolName === "todo") return null;
                    if (isTimelineToolCall(part)) {
                      // Summarized by the timeline above; edit_file's renderer
                      // still mounts through its tool UI for the canvas mirror.
                      // Drive tools stay on the timeline and also show file cards.
                      if (
                        part.toolName === "edit_file" ||
                        (part.toolName && isDrivePreviewTool(part.toolName))
                      ) {
                        return part.toolUI;
                      }
                      return null;
                    }
                    return part.toolUI ?? <ToolFallbackComponent {...part} />;
                  case "data":
                    return part.dataRendererUI;
                  case "file":
                    return (
                      <div data-slot="aui_assistant-message-file" className="py-1">
                        <File {...part} />
                      </div>
                    );
                  case "image":
                    return (
                      <div data-slot="aui_assistant-message-image" className="py-1">
                        <Image {...part} />
                      </div>
                    );
                  case "indicator":
                    // The live status line (AssistantThinking above the parts)
                    // covers this state with a label and elapsed time.
                    return null;
                  default:
                    return null;
                }
              }}
            </MessagePrimitive.GroupedParts>
          </SaveQuoteSelection>
          <ConnectionCards />
          <MessageSources />
          <MessageError />
        </div>
      </CitationInteractionProvider>

      <div
        data-slot="aui_assistant-message-footer"
        className="flex min-h-10 items-center gap-2 pt-1 pointer-coarse:min-h-12"
      >
        <BranchPicker />
        <AssistantActionBar />
        <MessageTime />
      </div>
    </MessagePrimitive.Root>
  );
};

const messageProse = (parts: readonly { type: string; text?: string }[]) =>
  copyableTextFromMessageText(
    parts
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text ?? "")
      .join("\n\n"),
  );

const AssistantProseCopy: FC = () => {
  const [copied, setCopied] = useState(false);
  const parts = useAuiState((s) => s.message.parts);
  return (
    <TooltipIconButton
      tooltip={copied ? "Copied" : "Copy"}
      onClick={() => {
        const prose = messageProse(parts);
        if (!prose || !navigator.clipboard) return;
        void navigator.clipboard.writeText(prose).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? (
        <CheckIcon />
      ) : (
        <CopyIcon />
      )}
    </TooltipIconButton>
  );
};

const AssistantActionBar: FC = () => {
  const status = useAuiState((s) =>
    s.message.isLast && !s.thread.isLoading ? s.message.status?.type : undefined,
  );
  // Keep this wrapper mounted. CSS can only fade from a previous running
  // paint, never on hydration or when the primitive reappears on hover.
  return (
    <div
      className={cn(
        status === "running" && "opacity-0",
        status === "complete" && "motion-safe:transition-opacity motion-safe:duration-200",
      )}
    >
      <AssistantActionButtons />
    </div>
  );
};

const AssistantActionButtons: FC = () => {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="aui-assistant-action-bar-root text-muted-foreground flex items-center [&_button]:size-9 [&_button]:rounded-full pointer-coarse:[&_button]:size-11"
    >
      <AssistantProseCopy />
      <ActionBarPrimitive.Reload asChild>
        <TooltipIconButton tooltip="Refresh">
          <RefreshCwIcon />
        </TooltipIconButton>
      </ActionBarPrimitive.Reload>
      <ActionBarMorePrimitive.Root>
        <ActionBarMorePrimitive.Trigger asChild>
          <TooltipIconButton
            tooltip="More"
            className="data-[state=open]:bg-accent"
          >
            <MoreHorizontalIcon />
          </TooltipIconButton>
        </ActionBarMorePrimitive.Trigger>
        <ActionBarMorePrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          className="aui-action-bar-more-content bg-popover text-popover-foreground data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:animate-out data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] overflow-hidden rounded-xl border p-1.5"
        >
          <ActionBarPrimitive.ExportMarkdown
            onExport={async (content) => {
              const prose = copyableTextFromMessageText(content);
              if (!prose) return;
              const blob = new Blob([prose], { type: "text/markdown" });
              const url = URL.createObjectURL(blob);
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = `message-${Date.now()}.md`;
              anchor.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 40_000);
            }}
            asChild
          >
            <ActionBarMorePrimitive.Item className="aui-action-bar-more-item hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none select-none">
              <DownloadIcon className="size-4" />
              Export as Markdown
            </ActionBarMorePrimitive.Item>
          </ActionBarPrimitive.ExportMarkdown>
        </ActionBarMorePrimitive.Content>
      </ActionBarMorePrimitive.Root>
    </ActionBarPrimitive.Root>
  );
};

const UserFilePart: FileMessagePartComponent = (part) => (
  <div data-slot="aui_user-message-file" className="py-1">
    <File {...part} />
  </div>
);

/**
 * Composer chips for held large pastes (the large-paste flow's rich element):
 * styled like attachment chips but as text snippets, with remove buttons.
 * Also registers a composer input plugin so Backspace on an empty composer
 * removes the most recent paste, Slack-style.
 */
const PasteAttachments: FC = () => {
  const { heldPastes, removePaste } = useLargePasteComposer();
  const aui = useAui();
  const pluginRegistry = INTERNAL.useComposerInputPluginRegistryOptional();
  const heldRef = useRef(heldPastes);
  heldRef.current = heldPastes;

  useEffect(() => {
    if (!pluginRegistry) {
      return;
    }

    return pluginRegistry.register({
      handleKeyDown(e) {
        if (e.key !== "Backspace") {
          return false;
        }

        if ((aui.composer.getState().text ?? "").length > 0) {
          return false;
        }

        const last = heldRef.current.at(-1);

        if (!last) {
          return false;
        }

        removePaste(last.id);
        return true;
      },
      setCursorPosition() {},
    });
  }, [aui, pluginRegistry, removePaste]);

  if (heldPastes.length === 0) {
    return null;
  }

  return (
    <div
      data-slot="aui_composer-pastes"
      className="flex w-full flex-row flex-wrap items-center gap-2"
    >
      {heldPastes.map((paste) => (
        <div
          key={paste.id}
          data-slot="aui_composer-paste"
          className="border-border/60 bg-background flex items-center gap-1.5 rounded-md border px-2 py-1"
        >
          <FileTextIcon className="text-muted-foreground size-3.5" />
          <span className="text-xs">
            Pasted text
            <span className="text-muted-foreground">
              {" · "}
              {paste.charCount.toLocaleString("en-US")} chars
            </span>
          </span>
          <button
            type="button"
            aria-label={`Remove pasted text (${paste.charCount.toLocaleString("en-US")} characters)`}
            className="text-muted-foreground hover:text-foreground rounded-full p-0.5"
            onClick={() => removePaste(paste.id)}
          >
            <XIcon className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
};

/**
 * User-message text renderer: paste blocks (the delimited inline blocks the
 * large-paste flow produces) render collapsed with a character-count summary
 * the reader can expand; every other segment renders like the default Text
 * part (pre-line paragraph). The message text itself is unchanged, so the
 * agent still receives the full content.
 */
const UserTextPart: TextMessagePartComponent = ({ text }) => {
  const segments = splitPasteBlocks(text);

  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "text" && segment.text.trim().length === 0 ? null : segment.kind ===
          "paste" ? (
          <details
            key={`paste-${segment.id}-${index}`}
            className="group border-border/70 bg-background/60 my-1 rounded-lg border"
          >
            <summary className="text-muted-foreground flex cursor-pointer list-none items-center gap-1.5 px-2 py-1 text-xs select-none">
              <ChevronRightIcon className="size-3 transition-transform group-open:rotate-90 [[open]>&]:rotate-90" />
              Pasted text · {segment.charCount.toLocaleString("en-US")} characters
            </summary>
            <pre className="max-h-64 overflow-auto px-3 pb-2 font-mono text-xs whitespace-pre-wrap">
              {segment.content}
            </pre>
          </details>
        ) : (
          <p key={`text-${index}`} style={{ whiteSpace: "pre-line" }}>
            {segment.text}
          </p>
        ),
      )}
    </>
  );
};

const UserImagePart: ImageMessagePartComponent = (part) => (
  <div data-slot="aui_user-message-image" className="py-1">
    <Image {...part} />
  </div>
);

const UserMessage: FC = () => {
  // Background subagent runs report back through the model-facing channel: eve
  // delivers the task notification as a user message ("Background task … is
  // completed. Result: …") so the conversation history carries the result.
  // That message is runtime plumbing, not something the human said — hide it
  // from the thread; the assistant's reply to it is the user-facing summary.
  const isTaskNotification = useAuiState((s) =>
    isHiddenThreadMessage(s.message),
  );
  useEffect(() => {
    if (!isTaskNotification) markWebTurn("feedback");
  }, [isTaskNotification]);
  if (isTaskNotification) return null;

  return (
    <MessagePrimitive.Root
      data-slot="aui_user-message-root"
      className="group grid auto-rows-auto grid-cols-[minmax(15%,1fr)_auto] content-start gap-y-2 [&:where(>*)]:col-start-2"
      data-role="user"
    >
      <MessageTime className="!col-start-1 row-start-1 max-w-full self-end justify-self-end truncate pe-2" />

      <UserMessageAttachments />

      <div className="aui-user-message-content-wrapper relative col-start-2 min-w-0">
        <div className={cn("aui-user-message-content peer empty:hidden", userBubble)}>
          <MessagePrimitive.Parts
            components={{ File: UserFilePart, Image: UserImagePart, Text: UserTextPart }}
          />
        </div>
      </div>

      <BranchPicker
        data-slot="aui_user-branch-picker"
        className="col-span-full col-start-1 row-start-3 -me-1 justify-end"
      />
    </MessagePrimitive.Root>
  );
};

const EditComposer: FC = () => {
  const { onComposerPaste } = useLargePasteComposer();

  return (
    <MessagePrimitive.Root
      data-slot="aui_edit-composer-wrapper"
      className="flex flex-col px-2 [contain-intrinsic-size:auto_200px] [content-visibility:auto]"
    >
      <ComposerPrimitive.Root className="aui-edit-composer-root border-border/60 dark:border-muted-foreground/15 ms-auto flex w-full max-w-[85%] cursor-text flex-col rounded-(--composer-radius) border bg-(--composer-bg)">
        <ComposerPrimitive.Input
          className="aui-edit-composer-input text-foreground min-h-14 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-base outline-none"
          autoFocus
          onPaste={onComposerPaste}
        />
        <div className="aui-edit-composer-footer mx-2.5 mb-2.5 flex items-center gap-1.5 self-end">
          <ComposerPrimitive.Cancel asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 rounded-full px-3.5"
            >
              Cancel
            </Button>
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send asChild>
            <Button size="sm" className="h-8 rounded-full px-3.5">
              Update
            </Button>
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
};

const BranchPicker: FC<BranchPickerPrimitive.Root.Props> = ({
  className,
  ...rest
}) => {
  return (
    <BranchPickerPrimitive.Root
      hideWhenSingleBranch
      className={cn(
        "aui-branch-picker-root text-muted-foreground -ms-2 me-2 inline-flex items-center text-xs",
        className,
      )}
      {...rest}
    >
      <BranchPickerPrimitive.Previous asChild>
        <TooltipIconButton tooltip="Previous">
          <ChevronLeftIcon />
        </TooltipIconButton>
      </BranchPickerPrimitive.Previous>
      <span className="aui-branch-picker-state font-medium">
        <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      </span>
      <BranchPickerPrimitive.Next asChild>
        <TooltipIconButton tooltip="Next">
          <ChevronRightIcon />
        </TooltipIconButton>
      </BranchPickerPrimitive.Next>
    </BranchPickerPrimitive.Root>
  );
};
