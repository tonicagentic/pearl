"use client";

import {
  useEveAgentRuntime,
  useEveError,
  useEveEvents,
  useEveSession,
} from "@assistant-ui/eve";
import { isEveSessionInactive } from "@/lib/chat/eve-session-recovery";
import { assertWebBillingAllowsSend } from "@/lib/billing/send-access";
import { EMPTY_REPLY_NOTICE, latestEmptyReply } from "@/lib/chat/empty-turn";
import { createStreamWriter } from "@/lib/chat/stream-writer";
import { createReconnectController, isTransportError } from "@/lib/chat/session-reconnect";
import { mergeTranscript } from "@/lib/chat/transcript";
import { discardLiveReplyLine, trackLiveReplyLine } from "@/lib/chat/live-reply-text";
import { isPearlChat } from "@/lib/chat/pearl-phase";
import type { SpokenTurn } from "@/lib/chat/spoken-turns";
import { beginWebTurn, markWebTurn } from "@/lib/chat/web-turn-trace";
import { persistWithRetry } from "@/lib/chat/persistence-retry";
import {
  absorbWebContentDelta,
  clearWebLiveReply,
  flushWebLiveReply,
  webLiveReplyKey,
} from "@/lib/chat/web-live-reply";
import { cn } from "@/lib/utils";
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  SimpleTextAttachmentAdapter,
  useAuiState,
  type AttachmentAdapter,
  type CompleteAttachment,
  type PendingAttachment,
} from "@assistant-ui/react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { Client } from "eve/client";
import type {
  SessionStoreSnapshot,
  ClientSessionState,
  MessageContent,
  SessionStreamEvent,
  PrepareSend,
} from "eve/client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useChatShell } from "@/app/_components/chat-shell-context";
import {
  canWarmWriter,
  createChatWriter,
  followWebTurn,
  recoverFirstDraft,
} from "./chat-writer";
import { ErrorToast } from "@/app/_components/error-toast";
import { SessionStatusBanner } from "@/app/_components/session-status";
import { SubagentRunsProvider, TaskGroup } from "@/components/assistant-ui/elements/task-card.aui";
import { expandHeldPastes, setLargePasteErrorHandler } from "@/lib/chat/large-paste";
import { getAgentMode } from "@/app/_components/agent-mode";
import { ComposerWorkModeContext } from "@/app/_components/mode-picker";
import { createWebWorkMode, initialWorkMode, workModeContext } from "./web-work-mode";
import { normalizeWorkMode, type WorkMode } from "@/lib/work-mode";
import {
  getEphemeralMode,
  setEphemeralMode,
} from "@/app/_components/ephemeral-mode";
import {
  DEFAULT_IMAGE_MODEL_KEY,
  DEFAULT_VECTOR_MODEL_KEY,
  getExplicitModelSelection,
  getImageModelSelection,
  getVectorModelSelection,
  IMAGE_MODELS,
  VECTOR_MODELS,
} from "@/app/_components/model-selection";
import { ProjectPickerDialog } from "@/app/_components/project-picker-dialog";
import {
  CHAT_ID_MARKER,
  CUSTOM_AGENT_ID_MARKER,
  EPHEMERAL_MARKER,
  MODE_MARKER,
  PROJECT_ID_MARKER,
  REMOTE_AGENT_ID_MARKER,
  WORK_MODE_MARKER,
} from "@/lib/agent-mode-context";
import {
  getRemoteAgentSelection,
  setRemoteAgentSelection,
  subscribeRemoteAgentSelection,
} from "@/app/_components/remote-agent-selection";
import { postWebAttention } from "@/lib/attention/web-client";
import { waitingLabelForText } from "@/lib/pearl-lane";
import { resetWaitingLabel, setWaitingLabel } from "@/lib/waiting-label";
import { ThreadSuggestedPrompts } from "@/components/assistant-ui/elements/suggested-prompts.aui";
import { Thread, type ThreadProps } from "@/components/assistant-ui/elements/thread.aui";
import {
  EditFileToolUI,
  ReadFileToolUI,
  WriteFileToolUI,
} from "@/components/assistant-ui/elements/file-tool.aui";
import { GenerateImageToolUI } from "@/components/assistant-ui/elements/generate-image-tool.aui";
import { GenerateSvgToolUI } from "@/components/assistant-ui/elements/generate-svg-tool.aui";
import {
  ListDriveFilesToolUI,
  ReadDriveFileToolUI,
} from "@/components/assistant-ui/elements/drive-tool.aui";
import {
  CanvasProvider,
  useCanvas,
} from "@/components/assistant-ui/elements/canvas-context";
import { ChatQuotesProvider } from "@/components/assistant-ui/elements/chat-quotes-context";
import {
  CanvasSplitBody,
  CanvasSplitLine,
  CanvasTabStrip,
} from "@/components/assistant-ui/elements/canvas-split";
import { MarkdownContent } from "@/components/assistant-ui/elements/markdown-content";
import { isEditableCanvasPath } from "@/lib/design/file-preview";
import { previewKindForPath } from "@/lib/design/preview-kind";
import type { BrowserTabInfo } from "@/lib/browser/types";
import { ghostButton, mono } from "@/lib/surfaces";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  FilePlusIcon,
  FolderOpenIcon,
  GlobeIcon,
  PanelRightIcon,
  PanelRightCloseIcon,
  RefreshCwIcon,
  XIcon,
} from "@/components/ui/icons";
import { ThreadActionsMenu } from "@/components/chat/thread-actions-menu";
import { EveAuthorization } from "@/components/eve-authorization";

const BrowserToolUI = dynamic(
  () =>
    import("@/components/assistant-ui/elements/browser-tool.aui").then(
      (m) => m.BrowserToolUI,
    ),
  { ssr: false },
);
const DesktopToolUI = dynamic(
  () =>
    import("@/components/assistant-ui/elements/desktop-tool.aui").then(
      (m) => m.DesktopToolUI,
    ),
  { ssr: false },
);
const CanvasLibraryPanel = dynamic(
  () =>
    import("@/components/assistant-ui/elements/canvas-library-panel").then(
      (m) => m.CanvasLibraryPanel,
    ),
  { ssr: false },
);
const MermaidBlock = dynamic(
  () =>
    import("@/components/assistant-ui/elements/mermaid-block").then(
      (m) => m.MermaidBlock,
    ),
  { ssr: false },
);
const SceneViewer = dynamic(
  () =>
    import("@/components/assistant-ui/elements/scene-viewer").then(
      (m) => m.SceneViewer,
    ),
  { ssr: false },
);
import {
  appendClientChatEvents,
  checkClientSendLimit,
  clearClientChatPendingMessage,
  createClientChat,
  markClientChatPendingMessage,
  markClientChatRead,
  prepareClientChat,
  setClientChatWorkMode,
  upgradeClientChatTitle,
} from "@/lib/chat/persistence-client";
import { chatPresence } from "@/lib/chat/events";
import { preferRenderableHydration } from "@/lib/chat/hydration-prefix";
import { displayTurns, historyEventTurns } from "@/lib/chat/offline-history";
import type { ActiveChat } from "@/lib/chat/types";

const EMPTY_EVENTS: readonly SessionStreamEvent[] = [];

// Stream-event persistence flush cadence in database mode: events buffer
// client-side and land in one batched server action per interval instead of
// one invocation per event (docs: checkpoint-optimization-plan.md).
const EVENT_FLUSH_INTERVAL_MS = 500;

// Screenshots and photos are downscaled before staging: a 3000px screenshot
// is ~3 MB while a 1600px JPEG is ~250 KB, and vision interpretation does not
// need the original resolution. Keeps several images per message under the
// server-action body limit and out of Postgres bloat.
const MAX_IMAGE_EDGE = 1600;
const DOWNSCALED_JPEG_QUALITY = 0.85;

async function readAsDataUrl(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

// Raster images larger than MAX_IMAGE_EDGE are downscaled to a JPEG. Returns
// null when the image is small enough to stage as-is (or cannot be decoded —
// the caller then stages the original file).
async function downscaleForStaging(file: File): Promise<File | null> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return null;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const longestEdge = Math.max(bitmap.width, bitmap.height);

    if (longestEdge <= MAX_IMAGE_EDGE && file.size < 512 * 1024) {
      bitmap.close();
      return null;
    }

    const scale = MAX_IMAGE_EDGE / longestEdge;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      bitmap.close();
      return null;
    }

    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", DOWNSCALED_JPEG_QUALITY),
    );

    if (!blob) return null;

    const baseName = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } catch {
    return null;
  }
}

// Image adapter: downscales oversized images at stage time, then sends the
// staged file as an inline image part (the eve channel and the model both
// accept data-URL images; verified end to end).
class DownscalingImageAttachmentAdapter implements AttachmentAdapter {
  accept = "image/png,image/jpeg,image/webp";

  async add({ file }: { file: File }): Promise<PendingAttachment> {
    const staged = (await downscaleForStaging(file)) ?? file;

    return {
      id: crypto.randomUUID(),
      type: "image",
      name: staged.name,
      contentType: staged.type || "image/png",
      file: staged,
      status: { type: "requires-action", reason: "composer-send" },
    };
  }

  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    return {
      id: attachment.id,
      type: "image",
      name: attachment.name,
      contentType: attachment.contentType ?? "image/png",
      content: [
        {
          type: "image",
          image: await readAsDataUrl(attachment.file),
        },
      ],
      status: { type: "complete" },
    };
  }

  async remove(): Promise<void> {}
}


// PDFs: the built-in Simple adapters cover images and text only. This minimal
// adapter stages a PDF as a data-URL file part, which the eve channel and the
// model both accept.
class PdfAttachmentAdapter implements AttachmentAdapter {
  accept = "application/pdf";

  async add({ file }: { file: File }): Promise<PendingAttachment> {
    return {
      id: crypto.randomUUID(),
      type: "document",
      name: file.name,
      contentType: file.type || "application/pdf",
      file,
      status: { type: "requires-action", reason: "composer-send" },
    };
  }

  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    const label = attachment.name;
    const base = {
      id: attachment.id,
      type: "document" as const,
      name: attachment.name,
      contentType: "application/pdf" as const,
      status: { type: "complete" } as const,
    };

    // The deployed model rejects PDF file parts, so the composer uploads the
    // PDF to /api/attachments (Blob archive + pdf-inspector extraction) and
    // delivers the extracted text as the message content instead.
    try {
      const form = new FormData();
      form.append("file", attachment.file, attachment.name);

      const res = await fetch("/api/attachments", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as
        | {
            attachmentId?: string;
            pages?: number | null;
            pdfType?: string | null;
            extractedText?: string | null;
            extractionNote?: string | null;
            error?: string;
          }
        | null;

      if (!res.ok || !data?.attachmentId) {
        throw new Error(data?.error ?? `Upload failed (${res.status}).`);
      }

      const attachmentId = data.attachmentId;
      const extractedText = data.extractedText ?? "";
      const pageCount = data.pages ?? null;
      const scanned =
        data.pdfType === "Scanned" || data.pdfType === "ImageBased";

      if (scanned) {
        return {
          ...base,
          content: [
            {
              type: "text",
              text: `[Attached PDF: ${label} (${pageCount ?? "?"} pages, attachment ${attachmentId}) — this PDF is scanned/image-based with no extractable text layer, so read_attachment cannot serve its contents.]`,
            },
          ],
        };
      }

      // First page inline for immediate context; the agent reads the rest
      // with the paged read_attachment tool.
      const firstPageMatch = extractedText.match(
        /\[page 1\]\n([\s\S]*?)(?:\n\n\[page 2\]|$)/,
      );
      const firstPage = firstPageMatch?.[1]?.trim() ?? "";

      return {
        ...base,
        content: [
          {
            type: "text",
            text: `[Attached PDF: ${label} — ${pageCount ?? "?"} pages, stored as attachment ${attachmentId}. Read any page with read_attachment({ attachmentId: "${attachmentId}", page: N }). Page 1:\n\n${firstPage}]`,
          },
        ],
      };
    } catch (error) {
      return {
        ...base,
        content: [
          {
            type: "text",
            text: `[Attached PDF: ${label} could not be processed.${
              error instanceof Error ? ` ${error.message}` : ""
            }]`,
          },
        ],
      };
    }
  }

  async remove(): Promise<void> {}
}

type AssistantChatSurfaceProps = {
  /**
   * Real chat id once the chat row exists, or null for a brand-new chat
   * (the row is created in prepareSend before the first turn).
   */
  readonly chatId: string | null;
  /** Loaded chat used to seed the runtime. Callers must remount (key) when it loads. */
  readonly activeChat: ActiveChat | null;
  readonly pendingUserMessage?: string | null;
  /** Prefill the composer once, without sending. */
  readonly composerDraft?: string | null;
  readonly onComposerDraftApplied?: () => void;
  readonly onChatCreated?: (chatId: string) => void;
  readonly onPendingUserMessageSettled?: (message?: string) => void;
  readonly onActiveChatUpdated?: (chat: ActiveChat) => void;
};

type RejectedTurn = {
  chatId: string | null;
  projectId: string | null;
  message: MessageContent;
  pendingText: string;
  clientContext: Record<string, string>;
  recovery?: { transcript: readonly SpokenTurn[]; nextIndex: number; sessionId: string };
};

/**
 * Outer shell remounts the runtime after a dead-session recovery so Pearl UI
 * history stays visible while eve starts a fresh session at line zero.
 */
export function AssistantChatSurface(props: AssistantChatSurfaceProps) {
  const { viewer } = useChatShell();
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [freshSession, setFreshSession] = useState(false);
  const [retryMessage, setRetryMessage] = useState<RejectedTurn | null>(null);

  useEffect(() => {
    setFreshSession(false);
    setRetryMessage(null);
    setSessionEpoch(0);
  }, [props.chatId, props.activeChat?.id]);

  return (
    <AssistantChatSurfaceInner
      key={`${viewer?.id ?? "signed-out"}:${props.chatId ?? "new"}:${sessionEpoch}`}
      {...props}
      freshSession={freshSession}
      retryMessage={retryMessage}
      seedEvents={props.activeChat?.events ?? EMPTY_EVENTS}
      onRetryConsumed={() => setRetryMessage(null)}
      onDeadSession={(message) => {
        // Only original sends arm lastOutgoingMessageRef. The replacement
        // consumes retryRef once; a later independent send can recover too.
        setFreshSession(true);
        setRetryMessage(message);
        setSessionEpoch((epoch) => epoch + 1);
      }}
    />
  );
}

function AssistantChatSurfaceInner({
  chatId,
  activeChat,
  pendingUserMessage = null,
  composerDraft = null,
  onComposerDraftApplied,
  onChatCreated,
  onPendingUserMessageSettled,
  onActiveChatUpdated,
  freshSession,
  retryMessage,
  seedEvents,
  onRetryConsumed,
  onDeadSession,
}: AssistantChatSurfaceProps & {
  readonly freshSession: boolean;
  readonly retryMessage: RejectedTurn | null;
  readonly seedEvents: readonly SessionStreamEvent[];
  readonly onRetryConsumed: () => void;
  readonly onDeadSession: (message: RejectedTurn) => void;
}) {
  const { activeChatId, requestSignIn, setActiveChatId, setupStatus, touchChat, viewer } =
    useChatShell();
  const storageMode = setupStatus.storageMode;
  const [clientError, setClientError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [prewarm, setPrewarm] = useState(false);
  const prewarmError = useRef<Error | undefined>(undefined);
  const [writer] = useState(() =>
    createChatWriter(freshSession ? undefined : activeChat?.session, (cursor) => {
      const client = new Client({ baseUrl: "" });
      void client.sessions.attach(cursor.sessionId, cursor)
        .end({ reason: "unused_prewarm" }).catch(() => {});
    }),
  );
  const [boundChatId, setBoundChatId] = useState(retryMessage?.chatId ?? chatId);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const activeChatIdRef = useRef<string | null>(boundChatId);
  const projectIdRef = useRef<string | null>(retryMessage?.projectId ?? activeChat?.projectId ?? null);
  const customAgentIdRef = useRef<string | null>(
    activeChat?.customAgent?.id ?? null,
  );
  const selectedRemoteAgent = useSyncExternalStore(
    subscribeRemoteAgentSelection,
    getRemoteAgentSelection,
    () => activeChat?.remoteAgentId ?? null,
  );
  const builtinSpecialistKeyRef = useRef<string | null>(
    activeChat?.builtinSpecialistKey ?? null,
  );
  const [workView, setWorkView] = useState(() => ({
    mode: retryMessage?.clientContext[WORK_MODE_MARKER]
      ? normalizeWorkMode(retryMessage.clientContext[WORK_MODE_MARKER])
      : initialWorkMode(activeChat),
    busy: false,
  }));
  const [work] = useState(() => createWebWorkMode(workView.mode, setWorkView));
  const selectWorkMode = useCallback((next: WorkMode) => {
    if (customAgentIdRef.current || getRemoteAgentSelection()) return;
    const id = activeChatIdRef.current;
    // A draft (including a temporary chat) has no row to patch.
    const save = id
      ? (mode: WorkMode) => setClientChatWorkMode(storageMode, id, mode)
      : undefined;
    void work.select(next, save).catch((error) => {
      setDismissedError(null);
      setClientError(error instanceof Error ? error.message : "Could not save work mode.");
    });
  }, [storageMode, work]);
  const workSelection = useMemo(
    () => activeChat?.customAgent ? null : { ...workView, select: selectWorkMode },
    [activeChat?.customAgent, selectWorkMode, workView],
  );
  const nextEventIndex = retryMessage?.recovery?.nextIndex ??
    activeChat?.nextEventIndex ??
    Math.max(seedEvents.length, activeChat?.events.length ?? 0);
  // A replacement session only owns its suffix. Its source positions start
  // over, whereas absolute chat event indexes must keep advancing.
  const replacing = !writer.bound && seedEvents.length > 0;
  const hydratedFromIndexRef = useRef(activeChat?.hydratedFromIndex ?? 0);
  const [stream] = useState(() => createStreamWriter({
    nextIndex: nextEventIndex,
    sessionId: retryMessage?.recovery?.sessionId ?? activeChat?.session?.sessionId ?? null,
    inbox: activeChat?.session?.inbox,
    seedLength: replacing ? 0 : seedEvents.length,
    replayThrough: freshSession ? 0 : activeChat?.replayThrough ?? 0,
    save: input => persistWithRetry(() => appendClientChatEvents(storageMode, input)),
  }));
  const [transcript] = useState(() => retryMessage?.recovery?.transcript ??
    activeChat?.transcript ?? seedEvents.flatMap((event, index) =>
      historyEventTurns(event, (activeChat?.hydratedFromIndex ?? 0) + index)));
  const [archive] = useState<readonly SpokenTurn[]>(() =>
    freshSession || !activeChat?.session ? transcript : activeChat.archive ?? []);
  const reconnectRef = useRef<ReturnType<typeof createReconnectController> | null>(null);
  const interrupted = useRef<Error | null>(null);
  const expired = useRef(false);
  const lastOutgoingMessageRef = useRef<RejectedTurn | null>(null);
  const [inactiveSend, setInactiveSend] = useState<RejectedTurn | null>(null);
  const failedRow = useRef<string | undefined>(undefined);
  const previousFailure = useRef<string | undefined>(undefined);
  const pendingWriteRef = useRef<{ text: string } | null>(null);
  const retryRef = useRef(retryMessage);
  const sendingReplacement = useRef(false);
  const currentTitleRef = useRef(activeChat?.title ?? "New chat");
  const eventFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const projectPickWaiterRef = useRef<{
    resolve: (projectId: string) => void;
    reject: (error: Error) => void;
  } | null>(null);

  const isDisabled = !viewer || !setupStatus.appReady;

  const mounted = useRef(false);
  const flushStream = useCallback(() => {
    if (eventFlushTimerRef.current !== null) clearTimeout(eventFlushTimerRef.current);
    eventFlushTimerRef.current = null;
    const id = activeChatIdRef.current;
    if (!writer.bound || !id) return;
    void stream.flush(id, writer.session).catch((error) => {
      if (mounted.current) setClientError(error instanceof Error ? error.message : "Failed to save stream progress.");
    });
  }, [stream, writer]);
  useEffect(() => {
    mounted.current = true;
    const onPageHide = (event: PageTransitionEvent) => {
      flushStream();
      if (!event.persisted) writer.abandon();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      mounted.current = false;
      // Ignore Strict Mode's synchronous setup/cleanup replay.
      queueMicrotask(() => {
        if (!mounted.current) {
          flushStream();
          writer.abandon();
        }
      });
    };
  }, [writer, flushStream]);

  useEffect(() => {
    // Mid-line live overlay and waiting state belong to one chat — drop on switch.
    clearWebLiveReply();
    resetWaitingLabel();
  }, [chatId]);

  useEffect(() => {
    if (activeChat) projectIdRef.current = activeChat.projectId;
  }, [activeChat?.projectId]);

  useEffect(() => {
    customAgentIdRef.current = activeChat?.customAgent?.id ?? null;
  }, [activeChat?.customAgent?.id]);

  useEffect(() => {
    builtinSpecialistKeyRef.current = activeChat?.builtinSpecialistKey ?? null;
  }, [activeChat?.builtinSpecialistKey]);

  useEffect(() => {
    setRemoteAgentSelection(activeChat?.remoteAgentId ?? null);
    if (activeChat?.id) {
      setEphemeralMode(false);
    }
  }, [activeChat?.id, activeChat?.remoteAgentId]);

  const persistSessionChange = useCallback(
    (session: ClientSessionState | undefined) => {
      if (writer.bound && session && writer.session?.sessionId === session.sessionId &&
          writer.session.streamIndex === session.streamIndex) {
        // eve also publishes session changes after every received line.
        // A receipt, unlike an unrelated line, does not advance the read cursor.
        lastOutgoingMessageRef.current = null;
        sendingReplacement.current = false;
      }
      const bind = writer.session?.sessionId !== session?.sessionId;
      const inboxChanged = writer.session?.inbox !== session?.inbox;
      writer.observe(session);
      const id = activeChatIdRef.current;

      if (!writer.bound || !id || !session) {
        return;
      }

      if (bind || inboxChanged || !session.streamIndex) flushStream();
    },
    [flushStream, writer],
  );

  const persistStreamEvent = useCallback(
    (event: SessionStreamEvent) => {
      if (!writer.bound || writer.abandoned) return;
      trackLiveReplyLine(webLiveReplyKey, event.meta.endOfLine);
      if (event.type === "delivery.admitted" || event.type === "delivery.consumed") {
        markWebTurn("accepted", writer);
        // A later disconnect is not a rejection of this message.
        lastOutgoingMessageRef.current = null;
        sendingReplacement.current = false;
      }
      if (event.type === "model.requested") markWebTurn("model", writer);
      if (event.type === "call.requested") markWebTurn("tool", writer);
      // Paint mid-line tokens ahead of eve's endOfLine snapshot fold.
      if (event.type === "content.delta") {
        const data = event.data as {
          readonly delta?: unknown;
          readonly partId?: unknown;
          readonly kind?: unknown;
        };
        if (
          typeof data.delta === "string" &&
          typeof data.partId === "string"
        ) {
          const kind =
            typeof data.kind === "string" ? data.kind : undefined;
          if ((!kind || kind === "text") && data.delta) markWebTurn("delta", writer);
          const turnId =
            typeof event.scope?.turnId === "string"
              ? event.scope.turnId
              : undefined;
          absorbWebContentDelta({
            turnId,
            partId: data.partId,
            kind,
            delta: data.delta,
          });
        }
      } else if (
        event.type === "content.completed" ||
        event.type.startsWith("call.") ||
        event.type === "interaction.opened" ||
        event.type === "turn.started"
      ) {
        flushWebLiveReply();
      } else if (
        event.type === "turn.settled" ||
        event.type === "session.ended"
      ) {
        flushWebLiveReply();
        clearWebLiveReply();
        resetWaitingLabel();
      }

      const id = activeChatIdRef.current;

      if (!id) {
        return;
      }

      if (!stream.receive(event)) return;
      eventFlushTimerRef.current ??= setTimeout(flushStream,
        storageMode === "browser" ? 0 : EVENT_FLUSH_INTERVAL_MS);
    },
    [storageMode, writer, stream, flushStream],
  );

  const persistSnapshot = useCallback(
    (snapshot: SessionStoreSnapshot) => {
      const id = activeChatIdRef.current;
      const pending = pendingWriteRef.current;

      if (!writer.bound || !id) {
        return;
      }

      void (async () => {
        try {
          if (eventFlushTimerRef.current !== null) {
            clearTimeout(eventFlushTimerRef.current);
            eventFlushTimerRef.current = null;
          }
          // Only onEvent assigns durable indices. A finish must never re-index
          // synthesized admissions, session markers or a replayed history row.
          const eventsForPresence = snapshot.events;
          const savedTranscript = mergeTranscript(transcript, stream.transcript);
          const { confirmed } = await stream.flush(id, snapshot.session);
          if (pending?.text) {
            const upgraded = await upgradeClientChatTitle(storageMode, {
              chatId: id, firstUserText: pending.text,
            });
            if (upgraded.title) currentTitleRef.current = upgraded.title;
          }
          if (!mounted.current || id !== activeChatIdRef.current || confirmed < stream.confirmed) return;
          const presence = chatPresence(eventsForPresence, {
            lastReadAt: new Date().toISOString(),
          });
          touchChat({
            id,
            title: currentTitleRef.current,
            updatedAt: new Date().toISOString(),
            waitingForInput: presence === "waiting",
            presence: presence === "unread" ? "idle" : presence,
          });
          void markClientChatRead(storageMode, id).catch(() => {});
          // A slow title upgrade must not clear the following send's pending marker.
          if (pending?.text && pending === pendingWriteRef.current) {
            pendingWriteRef.current = null;
            void clearClientChatPendingMessage(storageMode, id, pending.text).catch(() => {});
          }
          onActiveChatUpdated?.({
            id,
            events: eventsForPresence,
            pendingUserMessage: null,
            projectId: projectIdRef.current,
            remoteAgentId: getRemoteAgentSelection(),
            customAgent: activeChat?.customAgent ?? null,
            builtinSpecialistKey: builtinSpecialistKeyRef.current,
            workMode: work.mode,
            session: snapshot.session,
            transcript: savedTranscript,
            archive,
            replayIds: freshSession ? undefined : activeChat?.replayIds,
            replayThrough: freshSession ? 0 : activeChat?.replayThrough,
            hasOlder: activeChat?.hasOlder,
            archiveBefore: activeChat?.archiveBefore,
            nextEventIndex: confirmed,
            hydratedFromIndex: hydratedFromIndexRef.current,
            // Keep the source readable until each ID appears in eve's projection.
            spokenTurns: activeChat?.spokenTurns ?? [],
            quickTurns: activeChat?.quickTurns ?? [],
            title: currentTitleRef.current,
          });
          onPendingUserMessageSettled?.();
        } catch (error) {
          setClientError(
            error instanceof Error ? error.message : "Failed to save chat.",
          );
        }
      })();
    },
    [
      stream,
      transcript,
      archive,
      activeChat?.hasOlder,
      activeChat?.archiveBefore,
      activeChat?.replayIds,
      activeChat?.replayThrough,
      freshSession,
      activeChat?.customAgent,
      activeChat?.quickTurns,
      activeChat?.spokenTurns,
      onActiveChatUpdated,
      onPendingUserMessageSettled,
      storageMode,
      touchChat,
      work,
      writer,
    ],
  );

  const prepareSend = useCallback(
    async (input: Parameters<PrepareSend>[0]): Promise<Parameters<PrepareSend>[0]> => {
      if (!viewer) {
        requestSignIn();
        throw new Error("Sign in to send messages.");
      }
      // eve checks that the interaction is open before prepareSend. Never
      // replay a decision against a missing or known-inactive session.
      if (input.answers && (!writer.session || expired.current)) {
        throw new Error("This request expired. Send a new message to continue.");
      }

      beginWebTurn(writer);
      setPrewarm(false);
      // The old session explicitly rejected this already-prepared message.
      // Keep its binding, attachments and picker choices; don't charge twice.
      const retry = retryRef.current;
      if (retry && input.message !== undefined) {
        retryRef.current = null;
        sendingReplacement.current = true;
        pendingWriteRef.current = { text: retry.pendingText };
        try {
          await assertWebBillingAllowsSend();
        } catch (error) {
          writer.denied();
          throw error;
        }
        writer.bind();
        return { ...input, message: retry.message, clientContext: retry.clientContext };
      }

      const firstPart = typeof input.message === "string" ? null : input.message?.[0];
      const messageText = typeof input.message === "string"
        ? input.message
        : firstPart?.type === "text" && !firstPart.text.startsWith("[Attached PDF: ")
          ? firstPart.text
          : "";
      const mode = getAgentMode();
      const selected = getExplicitModelSelection();
      const ephemeral = !activeChatIdRef.current && getEphemeralMode();
      sendingReplacement.current = false;
      lastOutgoingMessageRef.current = null;
      previousFailure.current = failedRow.current;
      setInactiveSend(null);

      // A dismissed project picker must not consume quota or create a chat.
      if (input.message !== undefined && mode === "plan" && !projectIdRef.current) {
        if (ephemeral) {
          throw new Error("Switch off Temporary chat to save a project plan.");
        }
        if (storageMode !== "database") {
          throw new Error("Plan mode needs durable storage and a project.");
        }
        const projectId = await new Promise<string>((resolve, reject) => {
          projectPickWaiterRef.current = { resolve, reject };
          setProjectPickerOpen(true);
        });
        projectIdRef.current = projectId;
      }

      const id = activeChatIdRef.current;
      pendingWriteRef.current = null;
      const cursor = writer.prepare();
      // Match mobile billingReady: refuse the send before eve starts a turn.
      // The billing-gate hook remains the hard stop if this check cannot run.
      try {
        await assertWebBillingAllowsSend();
      } catch (error) {
        writer.denied();
        throw error;
      }
      const remoteAgentId = getRemoteAgentSelection();
      let turnWorkMode = work.mode;
      let created: { id: string; title: string } | undefined;
      if (ephemeral) {
        // Temporary chats still count toward the limit, but have no chat row.
        const limit = await checkClientSendLimit(storageMode, { message: messageText });
        if (!limit.allowed) {
          writer.denied();
          throw new Error(`${limit.message} Retry in ${limit.retryAfter}s.`);
        }
      } else if (storageMode === "database") {
        const result = await work.prepare(() => prepareClientChat({
          requestId: crypto.randomUUID(),
          chatId: id,
          message: messageText || undefined,
          projectId: projectIdRef.current,
          builtinSpecialistKey: builtinSpecialistKeyRef.current,
          workMode: !id && !customAgentIdRef.current && !remoteAgentId ? turnWorkMode : undefined,
          session: cursor,
        }));
        if (!result.allowed) {
          writer.denied();
          throw new Error(`${result.message} Retry in ${result.retryAfter}s.`);
        }
        currentTitleRef.current = result.chat.title;
        projectIdRef.current = result.chat.projectId;
        turnWorkMode = result.chat.workMode;
        if (!id) created = result.chat;
      } else if (!id) {
        created = await createClientChat(storageMode, {
          pendingUserMessage: messageText,
          workMode: remoteAgentId ? undefined : turnWorkMode,
        });
      } else if (messageText) {
        await markClientChatPendingMessage(storageMode, { chatId: id, message: messageText });
      }

      if (writer.abandoned) throw new Error("Chat closed before sending.");
      markWebTurn("prepared", writer);
      writer.bind();
      if (cursor && storageMode === "database") stream.bind(cursor.sessionId);
      pendingWriteRef.current = messageText ? { text: messageText } : null;
      if (created) {
        activeChatIdRef.current = created.id;
        currentTitleRef.current = created.title;
        setBoundChatId(created.id);
        setActiveChatId(created.id);
        touchChat({
          ...created,
          projectId: projectIdRef.current,
          updatedAt: new Date().toISOString(),
          waitingForInput: false,
          presence: "working",
        });
        onChatCreated?.(created.id);
        if (remoteAgentId && storageMode === "database") {
          void fetch(`/api/chats/${encodeURIComponent(created.id)}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ remoteAgentId }),
          }).catch(() => {
            // Selection still rides clientContext for this turn.
          });
        }
      }

      // Native prewarm can finish while the preparation POST is in flight.
      // A later completion is handled by onSessionChange after bind().
      if (!cursor && writer.session) persistSessionChange(writer.session);
      if (messageText) {
        setWaitingLabel(waitingLabelForText(messageText));
      }

      // Large pastes travel attachment-style: limits, title, and the pending
      // restore message see the composer text (held pastes are chips), while
      // the outgoing turn message carries the full inline blocks.
      if (input.message !== undefined) {
        // Mode, project, and model ride the turn as ephemeral clientContext.
        // The agent reads them from context.instruction messages
        // (agent/lib/turn-context.ts, agent/model-selection.ts).
        const selectedImage = IMAGE_MODELS.find(
          (model) => model.key === getImageModelSelection(),
        );
        const selectedVector = VECTOR_MODELS.find(
          (model) => model.key === getVectorModelSelection(),
        );
        const clientContext: Record<string, string> = {
          [MODE_MARKER]: mode,
          ...workModeContext(turnWorkMode, customAgentIdRef.current, remoteAgentId),
        };
        if (ephemeral) {
          clientContext[EPHEMERAL_MARKER] = "true";
        }
        if (projectIdRef.current) {
          clientContext[PROJECT_ID_MARKER] = projectIdRef.current;
        }
        if (activeChatIdRef.current) {
          clientContext[CHAT_ID_MARKER] = activeChatIdRef.current;
        }
        if (customAgentIdRef.current) {
          clientContext[CUSTOM_AGENT_ID_MARKER] = customAgentIdRef.current;
        }
        if (remoteAgentId) {
          clientContext[REMOTE_AGENT_ID_MARKER] = remoteAgentId;
        }
        if (selected) {
          clientContext.eveModelSelection = selected;
        }
        if (selectedImage && selectedImage.key !== DEFAULT_IMAGE_MODEL_KEY) {
          clientContext.eveImageModelSelection = selectedImage.key;
        }
        if (selectedVector && selectedVector.key !== DEFAULT_VECTOR_MODEL_KEY) {
          clientContext.eveVectorModelSelection = selectedVector.key;
        }
        const expanded = expandHeldPastes(messageText).text;
        const message: MessageContent = typeof input.message === "string"
          ? expanded
          : expanded === messageText
            ? input.message
            : [{ type: "text", text: expanded }, ...input.message.slice(messageText ? 1 : 0)];
        lastOutgoingMessageRef.current = {
          message,
          pendingText: messageText,
          clientContext,
          chatId: activeChatIdRef.current,
          projectId: projectIdRef.current,
        };
        return { ...input, message, clientContext };
      }

      return input;
    },
    [
      writer,
      stream,
      persistSessionChange,
      onChatCreated,
      requestSignIn,
      setActiveChatId,
      storageMode,
      touchChat,
      viewer,
      work,
    ],
  );

  // Repair before hydrate: a presence mirror or meta.next jump in the saved
  // log can leave events on already-covered lines, and SessionStore throws
  // ("Saved events overlap source lines…") during useEveAgentRuntime.
  const [{ initialEvents, initialSession }] = useState(() => {
    const saved = freshSession ? undefined : activeChat?.session;
    const { events, streamIndex } = preferRenderableHydration(saved ? seedEvents : EMPTY_EVENTS, saved);
    // A replacement session starts at line zero. Seeding its store with the
    // old stream's positions would skip the new reply and revive old actions.
    return {
      initialEvents: saved ? events : EMPTY_EVENTS,
      initialSession: saved && { ...saved, streamIndex: streamIndex ?? saved.streamIndex },
    };
  });

  const legacyTurns = useMemo(() => [
    ...archive,
    ...displayTurns(activeChat?.spokenTurns),
    ...displayTurns(activeChat?.quickTurns),
  ], [archive, activeChat?.spokenTurns, activeChat?.quickTurns]);

  const runtimeOptions = {
    adapters: {
      // Composer attachments: images and text via the built-in adapters, PDFs
      // via a minimal data-URL adapter. Media types match the eve channel's
      // upload policy (agent/channels/eve.ts).
      attachments: new CompositeAttachmentAdapter([
        // Downscaling first (png/jpeg/webp); SimpleImage stays as the
        // fallback for other image types (e.g. gif).
        new DownscalingImageAttachmentAdapter(),
        new SimpleImageAttachmentAdapter(),
        new SimpleTextAttachmentAdapter(),
        new PdfAttachmentAdapter(),
      ]),
    },
    // The coordinator below owns the first resume as well as subsequent retries.
    resume: false,
    prewarm,
    followWhile: followWebTurn,
    initialEvents,
    initialSession,
    onEvent: persistStreamEvent,
    onFinish: persistSnapshot,
    // Persist the session cursor the moment eve returns it — waiting for the
    // settle snapshot leaves the chat row unlinked for the whole first turn,
    // which breaks features keyed on the eve session id (agent files).
    onSessionChange: persistSessionChange,
    onError: (error: Error) => {
      if (prewarm && writer.warming) {
        prewarmError.current = error;
        return;
      }
      if (writer.abandoned) return;
      if (isTransportError(error)) {
        interrupted.current = error;
        // A lost POST response must never turn into an automatic resend
        // when a subsequent GET reports an expired session.
        if (lastOutgoingMessageRef.current || sendingReplacement.current) {
          lastOutgoingMessageRef.current = null;
          sendingReplacement.current = false;
          setClientError("Delivery couldn’t be confirmed. Check the conversation before sending again.");
        }
        stream.discardLine();
        discardLiveReplyLine(webLiveReplyKey);
        void reconnectRef.current?.request();
        return;
      }
      if (!isEveSessionInactive(error)) return;
      expired.current = true;
      if (sendingReplacement.current) {
        sendingReplacement.current = false;
        setClientError("The new session could not accept your message. Please try again.");
      }
      setInactiveSend(lastOutgoingMessageRef.current);
    },
    prepareSend: async (input: Parameters<PrepareSend>[0]) => {
      try {
        return await prepareSend(input);
      } catch (error) {
        // This failure precedes the message POST. Do not hide it as a
        // dropped read stream or report an ambiguous delivery.
        if (isTransportError(error)) {
          throw new Error("Could not prepare this conversation. Your message wasn’t sent.");
        }
        throw error;
      }
    },
    isDisabled,
    // Follow child agent sessions so live subagent tool/status phases
    // reach the thinking-states line and session timeline.
    followAgents: true,
  };
  const runtime = useEveAgentRuntime(runtimeOptions);

  const thread = runtime.thread;
  const [initialDraft] = useState(() => freshSession ? null : recoverFirstDraft(activeChat));
  useEffect(() => {
    if (initialDraft && !thread.composer.getState().text) {
      thread.composer.setText(initialDraft);
    }
  }, [thread, initialDraft]);

  useEffect(() => {
    const update = () => {
      const state = thread.getState();
      setIsRunning(state.isRunning);
      const last = state.messages.findLast(message => message.role === "user");
      failedRow.current = last?.metadata.custom.optimistic && last.metadata.custom.status === "failed"
        ? last.id : undefined;
      // The stream and POST share onError. Require a newly failed submission,
      // not just a 410 on a concurrent stream, before replaying the message.
      const session = writer.session;
      if (!inactiveSend || !session || lastOutgoingMessageRef.current !== inactiveSend ||
          !failedRow.current || previousFailure.current === failedRow.current) return;
      lastOutgoingMessageRef.current = null;
      const recover = () => {
        if (!mounted.current || writer.session?.sessionId !== session.sessionId || lastOutgoingMessageRef.current) return;
        onDeadSession({
          ...inactiveSend,
          recovery: {
            sessionId: session.sessionId, nextIndex: stream.confirmed,
            transcript: mergeTranscript(transcript, stream.transcript),
          },
        });
      };
      if (!inactiveSend.chatId) recover();
      else void stream.flush(inactiveSend.chatId, session).then(recover, () => {
        if (mounted.current) setClientError("Could not save this conversation. Your message has not been resent.");
      });
    };
    update();
    return thread.subscribe(update);
  }, [thread, inactiveSend, writer, stream, transcript, onDeadSession]);

  useEffect(() => {
    const controller = createReconnectController({
      eligible: () => mounted.current && writer.bound && !!writer.session && !expired.current &&
        !writer.abandoned && document.visibilityState === "visible" && navigator.onLine,
      resume: async () => {
        interrupted.current = null;
        await runtime.threads.reloadMainThread();
        if (interrupted.current) throw interrupted.current;
      },
      onSuccess: flushStream,
      onTerminal: error => { if (isEveSessionInactive(error)) expired.current = true; },
    });
    reconnectRef.current = controller;
    const catchUp = () => { void controller.request(); };
    if (initialSession) catchUp();
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    return () => {
      controller.dispose();
      reconnectRef.current = null;
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
    };
  }, [runtime, initialSession, writer, flushStream]);

  const submittedPending = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingUserMessage) {
      submittedPending.current = null;
      return;
    }
    if (isDisabled || isRunning || freshSession || submittedPending.current === pendingUserMessage) {
      return;
    }

    submittedPending.current = pendingUserMessage;
    onPendingUserMessageSettled?.(pendingUserMessage);
    thread.append(pendingUserMessage);
  }, [
    freshSession,
    isDisabled,
    isRunning,
    onPendingUserMessageSettled,
    pendingUserMessage,
    thread,
  ]);

  // Seamless dead-session recovery: remounted runtime retries the same message.
  const retried = useRef(false);
  useEffect(() => {
    if (isDisabled || isRunning || !retryMessage || retried.current) {
      return;
    }
    retried.current = true;
    const { message } = retryMessage;
    onRetryConsumed();
    thread.append(typeof message === "string"
      ? message
      : message.find((part) => part.type === "text")?.text || "Attachment");
  }, [isDisabled, isRunning, onRetryConsumed, retryMessage, thread]);

  const toastError =
    clientError !== null && dismissedError !== clientError ? clientError : null;

  // Paste-flow errors (size cap, chip cap) surface through the same toast.
  useEffect(() => {
    setLargePasteErrorHandler(setClientError);
  }, [setClientError]);

  const onTyping = () => {
    const state = thread.getState();
    if (canWarmWriter({
      active: activeChatId === activeChatIdRef.current && document.visibilityState === "visible",
      authenticated: Boolean(viewer && !viewer.isAnonymous && setupStatus.authReady),
      online: navigator.onLine,
      eligible: !isDisabled && !freshSession && !pendingUserMessage &&
        storageMode === "database" && !getEphemeralMode() &&
        !state.isRunning && !state.isLoading && !state.messages.length,
      chat: activeChat,
    }) && writer.warm()) setPrewarm(true);
  };

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerWorkModeContext.Provider value={workSelection}>
      <CanvasProvider chatId={boundChatId}>
      <ChatQuotesProvider chatId={boundChatId}>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex h-[var(--chat-chrome-height)] items-center gap-2 px-2 md:px-3">
            <div className="pointer-events-auto ml-auto flex items-center gap-1">
              <CanvasSidebarToggle />
              <ThreadActionsMenu chatId={boundChatId} />
            </div>
          </div>

          {toastError ? (
            <ErrorToast
              message={toastError}
              onDismiss={() => setDismissedError(clientError)}
            />
          ) : null}

          <WriteFileToolUI />
          <EditFileToolUI />
          <ReadFileToolUI />
          <BrowserToolUI />
          <DesktopToolUI />
          <GenerateImageToolUI />
          <GenerateSvgToolUI />
          <ListDriveFilesToolUI />
          <ReadDriveFileToolUI />
          <SessionStatusBanner isRunning={isRunning} />
          <CanvasLayout
            composerDraft={composerDraft}
            showPearl={isPearlChat(activeChat?.customAgent, selectedRemoteAgent)}
            history={activeChat ? {
              chatId: activeChat.id,
              before: storageMode === "database" && activeChat.hasOlder ? activeChat.hydratedFromIndex : 0,
              archiveBefore: storageMode === "database" ? activeChat.archiveBefore : undefined,
              replayIds: freshSession ? undefined : activeChat.replayIds,
            } : undefined}
            legacyTurns={legacyTurns}
            onComposerDraftApplied={onComposerDraftApplied}
            onTyping={prewarm ? undefined : onTyping}
          />

          <EveAuthorization />
          <ProjectPickerDialog
            onOpenChange={(open) => {
              setProjectPickerOpen(open);
              if (!open && projectPickWaiterRef.current) {
                projectPickWaiterRef.current.reject(
                  new Error("Choose a project to use Plan mode."),
                );
                projectPickWaiterRef.current = null;
              }
            }}
            onSelect={(project) => {
              projectIdRef.current = project.id;
              projectPickWaiterRef.current?.resolve(project.id);
              projectPickWaiterRef.current = null;
            }}
            open={projectPickerOpen}
          />
        </div>

        {boundChatId && writer.bound ? <WebAttentionHeartbeat chatId={boundChatId} /> : null}
        <EveErrorToast prewarmError={prewarmError.current} hasClientError={toastError !== null} />
      </ChatQuotesProvider>
      </CanvasProvider>
      </ComposerWorkModeContext.Provider>
    </AssistantRuntimeProvider>
  );
}

function basename(path: string): string {
  return path.split("/").pop() || path;
}

function normalizeBrowserUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "about:blank";
  if (/^about:/i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
}

type BrowserApiResult = {
  readonly ok?: boolean;
  readonly controlMode?: "agent" | "user";
  readonly tabs?: readonly BrowserTabInfo[];
  readonly url?: string | null;
  readonly title?: string | null;
  readonly viewUrl?: string;
  readonly error?: string;
};

async function postBrowserOp(
  chatId: string,
  body: Record<string, unknown>,
): Promise<BrowserApiResult> {
  const res = await fetch(`/api/chats/${chatId}/browser`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    return (await res.json()) as BrowserApiResult;
  } catch {
    return { ok: false, error: `HTTP ${res.status}` };
  }
}

function CanvasSidebarToggle() {
  const { panelOpen, setPanelOpen } = useCanvas();
  return (
    <button
      type="button"
      aria-label={panelOpen ? "Hide sidebar" : "Show sidebar"}
      aria-pressed={panelOpen}
      className={cn(
        ghostButton,
        "text-foreground/60 hover:text-foreground size-8",
      )}
      onClick={() => setPanelOpen(!panelOpen)}
    >
      {panelOpen ? (
        <PanelRightCloseIcon className="size-4" />
      ) : (
        <PanelRightIcon className="size-4" />
      )}
    </button>
  );
}

function CanvasStartPage() {
  const { openBrowserUrl, openLibrary, openNewFile } = useCanvas();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
      <p className="text-foreground/50 text-[13px]">Open a tab to get started</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          className={cn(ghostButton, "h-9 gap-2 px-3 text-[13px]")}
          onClick={() => openBrowserUrl("about:blank")}
        >
          <GlobeIcon className="size-4" />
          Browser
        </button>
        <button
          type="button"
          className={cn(ghostButton, "h-9 gap-2 px-3 text-[13px]")}
          onClick={() => openLibrary()}
        >
          <FolderOpenIcon className="size-4" />
          Library
        </button>
        <button
          type="button"
          className={cn(ghostButton, "h-9 gap-2 px-3 text-[13px]")}
          onClick={() => {
            const name =
              typeof window !== "undefined"
                ? window.prompt("File name", "untitled.md")
                : "untitled.md";
            if (name === null) return;
            openNewFile(name.trim() || "untitled.md");
          }}
        >
          <FilePlusIcon className="size-4" />
          New file
        </button>
      </div>
    </div>
  );
}

function CanvasFilePreview({
  path,
  content,
  editable,
  onChange,
}: {
  readonly path: string;
  readonly content: string;
  readonly editable?: boolean;
  readonly onChange?: (next: string) => void;
}) {
  const kind = previewKindForPath(path);
  if (editable && onChange && isEditableCanvasPath(path)) {
    return (
      <textarea
        value={content}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={kind === "markdown" || kind === "text"}
        className="bg-background text-foreground min-h-0 w-full flex-1 resize-none border-0 p-4 font-mono text-[13px] leading-relaxed outline-none"
        aria-label={`Edit ${basename(path)}`}
      />
    );
  }
  switch (kind) {
    case "markdown":
      return (
        <MarkdownContent
          text={content}
          className="mx-auto max-w-[65ch] text-[13px]"
        />
      );
    case "html":
      return (
        <iframe
          title={basename(path)}
          srcDoc={content}
          sandbox=""
          className="h-full min-h-[20rem] w-full flex-1 border-0 bg-white"
          referrerPolicy="no-referrer"
        />
      );
    case "svg":
      return (
        <div className="flex min-h-[12rem] items-center justify-center overflow-auto p-4">
          {/* Render SVG via <img> data URI so embedded <script>/event handlers
              never execute in the Pearl origin. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`}
            alt={basename(path)}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      );
    case "audio": {
      const src = content.trim();
      const safeAudioSrc = /^(https?:|blob:|\/)/i.test(src);
      if (safeAudioSrc) {
        return (
          <div className="flex flex-1 items-center p-4">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio className="w-full" src={src} controls preload="metadata" />
          </div>
        );
      }
      return (
        <CanvasSplitLine className="text-foreground/55 text-sm">
          This audio file is not available as a preview URL.
        </CanvasSplitLine>
      );
    }
    case "pdf":
    case "image": {
      // Content may be a URL the agent wrote, or raw bytes are not expected
      // in text tabs — prefer an http(s), blob, app-relative, or typed data URL.
      const src = content.trim();
      const safePdfSrc =
        /^(https?:|blob:|\/)/i.test(src) ||
        /^data:application\/pdf(?:;base64)?,/i.test(src);
      const safeImageSrc =
        /^(https?:|blob:|\/)/i.test(src) ||
        /^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)(?:;charset=[^;,]+)?(?:;base64)?,/i.test(
          src,
        );
      if (kind === "pdf" && safePdfSrc) {
        return (
          <iframe
            title={basename(path)}
            src={src}
            referrerPolicy="no-referrer"
            className="h-full min-h-[20rem] w-full flex-1 border-0"
          />
        );
      }
      if (kind === "image" && safeImageSrc) {
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={basename(path)}
            className="mx-auto max-h-full max-w-full object-contain p-4"
          />
        );
      }
      return (
        <CanvasSplitLine className="text-foreground/55 text-sm">
          {kind === "pdf"
            ? "This PDF is not available as a preview URL."
            : "This image is not available as a preview URL."}
        </CanvasSplitLine>
      );
    }
    case "scene":
      return <SceneViewer content={content} className="min-h-[20rem] flex-1" />;
    case "mermaid":
      return <MermaidBlock code={content} className="m-4" />;
    default:
      return (
        <CanvasSplitLine className="font-mono text-xs whitespace-pre-wrap">
          {content}
        </CanvasSplitLine>
      );
  }
}

function CanvasBrowserChrome({
  url,
  controlMode,
  onNavigate,
  onBack,
  onForward,
  onReload,
  onToggleControl,
  onSaveSiteSession,
  savingSiteSession,
  siteSessionFeedback,
}: {
  readonly url: string;
  readonly controlMode: "agent" | "user";
  readonly onNavigate: (url: string) => void;
  readonly onBack: () => void;
  readonly onForward: () => void;
  readonly onReload: () => void;
  readonly onToggleControl: () => void;
  readonly onSaveSiteSession?: () => void;
  readonly savingSiteSession?: boolean;
  readonly siteSessionFeedback?: string | null;
}) {
  const [draft, setDraft] = useState(url);
  useEffect(() => {
    setDraft(url);
  }, [url]);

  return (
    <div className="border-foreground/[0.07] flex flex-col gap-1 border-b px-2 py-1.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Back"
          className={cn(ghostButton, "size-7 shrink-0")}
          onClick={onBack}
        >
          <ArrowLeftIcon className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          className={cn(ghostButton, "size-7 shrink-0")}
          onClick={onForward}
        >
          <ArrowRightIcon className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Reload"
          className={cn(ghostButton, "size-7 shrink-0")}
          onClick={onReload}
        >
          <RefreshCwIcon className="size-3.5" />
        </button>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            onNavigate(normalizeBrowserUrl(draft));
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Address"
            placeholder="Search or enter a URL"
            className="border-border/60 bg-foreground/[0.03] h-7 w-full rounded-md border px-2.5 text-[12px] outline-none"
          />
        </form>
        <span className={cn(mono, "text-foreground/35 hidden sm:inline")}>
          {controlMode === "user" ? "you" : "agent"}
        </span>
        <button
          type="button"
          className={cn(ghostButton, "h-7 shrink-0 px-2 text-[12px]")}
          onClick={onToggleControl}
        >
          {controlMode === "user" ? "Hand back" : "Take over"}
        </button>
        {controlMode === "user" && onSaveSiteSession ? (
          <button
            type="button"
            className={cn(ghostButton, "h-7 shrink-0 px-2 text-[12px]")}
            onClick={onSaveSiteSession}
            disabled={savingSiteSession}
          >
            {savingSiteSession ? "Saving…" : "Save login session"}
          </button>
        ) : null}
      </div>
      {siteSessionFeedback ? (
        <p
          className={cn(
            "px-1 text-[11px]",
            siteSessionFeedback.startsWith("Saved")
              ? "text-foreground/60"
              : "text-destructive",
          )}
        >
          {siteSessionFeedback}
        </p>
      ) : null}
    </div>
  );
}

function CanvasLayout({
  composerDraft,
  history,
  legacyTurns,
  onComposerDraftApplied,
  onTyping,
  showPearl,
}: Pick<ThreadProps, "composerDraft" | "history" | "legacyTurns" | "onComposerDraftApplied" | "onTyping" | "showPearl">) {
  const {
    chatId,
    tabs,
    activeTabId,
    panelOpen,
    document: doc,
    controlMode,
    viewUrl,
    desktopViewUrl,
    closePanel,
    selectWorkspaceTab,
    closeWorkspaceTab,
    syncBrowserPages,
    openBrowserUrl,
    openLibrary,
    openNewFile,
    updateDocument,
    setControlMode,
    setViewUrl,
    setDesktopViewUrl,
  } = useCanvas();

  const open = panelOpen;
  const active = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const hasPageTab = tabs.some((tab) => tab.kind === "page");
  const hasDesktopTab = tabs.some((tab) => tab.kind === "desktop");
  const [saving, setSaving] = useState(false);
  const [savingSiteSession, setSavingSiteSession] = useState(false);
  const [siteSessionFeedback, setSiteSessionFeedback] = useState<string | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty =
    active?.kind === "file" ? Boolean(active.dirty) : false;

  useEffect(() => {
    if (!chatId || !hasPageTab || viewUrl) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/chats/${chatId}/browser`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { viewUrl?: string };
        if (data.viewUrl && !cancelled) setViewUrl(data.viewUrl);
      } catch {
        // Leave the starting state; a later tool call can retry.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatId, hasPageTab, viewUrl, setViewUrl]);

  useEffect(() => {
    if (!chatId || !hasDesktopTab || desktopViewUrl) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/chats/${chatId}/desktop`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { viewUrl?: string };
        if (data.viewUrl && !cancelled) setDesktopViewUrl(data.viewUrl);
      } catch {
        // Leave the starting state; a later tool call can retry.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatId, hasDesktopTab, desktopViewUrl, setDesktopViewUrl]);

  // Ensure provisional page tabs (opened from + / links) create a real
  // Chromium page and sync the tab strip. Attempt each local pageId once.
  const provisionedLocalPages = useRef(new Set<string>());
  useEffect(() => {
    if (!chatId || !panelOpen) return;
    const page = active?.kind === "page" ? active : null;
    if (!page) return;
    if (!page.pageId.startsWith("local:")) return;
    if (provisionedLocalPages.current.has(page.pageId)) return;
    provisionedLocalPages.current.add(page.pageId);
    let cancelled = false;
    void (async () => {
      // Always open a new Chromium tab for provisional pages so links do not
      // overwrite an existing page the user was already viewing.
      const result = await postBrowserOp(chatId, {
        op: "new",
        ...(page.url ? { url: page.url } : {}),
      });
      if (cancelled) return;
      if (result.controlMode) setControlMode(result.controlMode);
      if (result.tabs?.length) {
        syncBrowserPages(result.tabs, { focusActivePage: true });
      } else {
        // Allow a retry if the sandbox was not ready yet.
        provisionedLocalPages.current.delete(page.pageId);
      }
      if (!viewUrl) {
        try {
          const res = await fetch(`/api/chats/${chatId}/browser`);
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as { viewUrl?: string };
          if (data.viewUrl) setViewUrl(data.viewUrl);
        } catch {
          // Retry on the next interaction.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    active,
    chatId,
    panelOpen,
    setControlMode,
    setViewUrl,
    syncBrowserPages,
    viewUrl,
  ]);

  const applyBrowserResult = useCallback(
    (result: BrowserApiResult) => {
      if (result.controlMode) setControlMode(result.controlMode);
      if (result.tabs?.length) {
        syncBrowserPages(result.tabs, { focusActivePage: true });
      }
    },
    [setControlMode, syncBrowserPages],
  );

  const onSelectTab = (tabId: string) => {
    selectWorkspaceTab(tabId);
    const tab = tabs.find((t) => t.id === tabId);
    if (tab?.kind === "page" && chatId && !tab.pageId.startsWith("local:")) {
      void postBrowserOp(chatId, { op: "select", tabId: tab.pageId }).then(
        applyBrowserResult,
      );
    }
  };

  const onCloseTab = (tabId: string) => {
    const tab = tabs.find((t) => t.id === tabId);
    closeWorkspaceTab(tabId);
    if (tab?.kind === "page" && chatId && !tab.pageId.startsWith("local:")) {
      void postBrowserOp(chatId, { op: "close", tabId: tab.pageId }).then(
        applyBrowserResult,
      );
    }
  };

  const setMode = (mode: "agent" | "user") => {
    setControlMode(mode);
    if (!chatId) return;
    void postBrowserOp(chatId, { op: "control", mode }).then(applyBrowserResult);
  };

  const saveSiteSession = useCallback(async () => {
    if (!chatId || active?.kind !== "page" || savingSiteSession) return;
    let domain = "";
    try {
      domain = new URL(active.url).hostname;
    } catch {
      setSiteSessionFeedback("Open a real site before saving a login session.");
      return;
    }
    setSavingSiteSession(true);
    setSiteSessionFeedback(null);
    try {
      const res = await fetch("/api/browser/site-sessions/capture", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chatId, domain }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? "Could not save login session.");
      }
      const data = (await res.json().catch(() => null)) as {
        domain?: string;
      } | null;
      setSiteSessionFeedback(`Saved ${data?.domain ?? domain}`);
    } catch (cause) {
      setSiteSessionFeedback(
        cause instanceof Error ? cause.message : "Could not save login session.",
      );
    } finally {
      setSavingSiteSession(false);
    }
  }, [active, chatId, savingSiteSession]);

  const runPageOp = (
    op: "navigate" | "back" | "forward" | "reload",
    url?: string,
  ) => {
    if (!chatId || active?.kind !== "page") return;
    const tabId = active.pageId.startsWith("local:") ? undefined : active.pageId;
    void postBrowserOp(chatId, {
      op,
      ...(tabId ? { tabId } : {}),
      ...(url ? { url } : {}),
    }).then(applyBrowserResult);
  };

  const saveActiveFile = useCallback(async () => {
    if (!chatId || !doc) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/chats/${chatId}/files`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: doc.path, content: doc.content }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? "Save failed");
      }
      updateDocument(doc.id, { note: "saved", dirty: false });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [chatId, doc, updateDocument]);

  return (
    <SubagentRunsProvider>
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          open && "md:flex-row",
        )}
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-col",
            open
              ? "max-md:flex-1 md:w-[26rem] md:shrink-0 md:border-r md:border-border/60"
              : "flex-1",
          )}
        >
          <Thread
            components={{
              TaskGroup,
              ...(chatId ? {} : { Welcome: ThreadSuggestedPrompts }),
            }}
            composerDraft={composerDraft}
            history={history}
            legacyTurns={legacyTurns}
            onComposerDraftApplied={onComposerDraftApplied}
            onTyping={onTyping}
            showPearl={showPearl}
          />
        </div>
        {open && (
          <div className="border-border/60 bg-background flex min-h-0 flex-1 flex-col max-md:h-80 max-md:shrink-0 max-md:border-t md:border-l">
            <CanvasTabStrip
              tabs={tabs.map((tab) => ({
                id: tab.id,
                kind: tab.kind,
                active: tab.id === activeTabId,
                label:
                  tab.kind === "file"
                    ? basename(tab.path)
                    : tab.kind === "desktop"
                      ? tab.title || "Desktop"
                      : tab.kind === "library"
                        ? tab.title || "Library"
                        : tab.title || tab.url || "Page",
                ...(tab.kind === "file" ? { path: tab.path } : {}),
              }))}
              onSelectTab={onSelectTab}
              onCloseTab={onCloseTab}
              onAddBrowser={() => openBrowserUrl("about:blank")}
              onAddLibrary={() => openLibrary()}
              onAddFile={() => {
                const name =
                  typeof window !== "undefined"
                    ? window.prompt("File name", "untitled.md")
                    : "untitled.md";
                if (name === null) return;
                openNewFile(name.trim() || "untitled.md");
              }}
              trailing={
                <>
                  {active?.kind === "desktop" ? (
                    <span
                      className={cn(mono, "text-foreground/35 hidden sm:inline")}
                    >
                      screen-relay
                    </span>
                  ) : null}
                  {doc && active?.kind === "file" ? (
                    <>
                      <span className={cn(mono, "text-foreground/30 px-1")}>
                        v{doc.version}
                        {dirty ? " · editing" : ""}
                      </span>
                      {chatId && isEditableCanvasPath(doc.path) ? (
                        <button
                          type="button"
                          className={cn(ghostButton, "h-7 px-2 text-[12px]")}
                          disabled={saving || !dirty}
                          onClick={() => void saveActiveFile()}
                        >
                          {saving ? "Saving…" : "Save"}
                        </button>
                      ) : null}
                      {chatId ? (
                        <a
                          href={`/api/chats/${encodeURIComponent(chatId)}/files?path=${encodeURIComponent(doc.path)}&download=1`}
                          download={basename(doc.path)}
                          className={cn(ghostButton, "h-7 px-2 text-[12px]")}
                        >
                          Download
                        </a>
                      ) : null}
                    </>
                  ) : null}
                  <button
                    type="button"
                    aria-label="Hide sidebar"
                    className={cn(ghostButton, "size-7 shrink-0")}
                    onClick={() => closePanel()}
                  >
                    <XIcon className="size-3.5" />
                  </button>
                </>
              }
            />
            {active?.kind === "page" ? (
              <>
                <CanvasBrowserChrome
                  url={active.url === "about:blank" ? "" : active.url}
                  controlMode={controlMode}
                  onNavigate={(url) => runPageOp("navigate", url)}
                  onBack={() => runPageOp("back")}
                  onForward={() => runPageOp("forward")}
                  onReload={() => runPageOp("reload")}
                  onToggleControl={() =>
                    setMode(controlMode === "user" ? "agent" : "user")
                  }
                  onSaveSiteSession={() => void saveSiteSession()}
                  savingSiteSession={savingSiteSession}
                  siteSessionFeedback={siteSessionFeedback}
                />
                <div className="bg-foreground/[0.03] relative min-h-0 flex-1">
                  {viewUrl ? (
                    <iframe
                      title={active.title || active.url || "Browser"}
                      src={viewUrl}
                      className="absolute inset-0 h-full w-full border-0"
                      referrerPolicy="no-referrer"
                      allow="clipboard-read; clipboard-write"
                    />
                  ) : (
                    <div className="text-foreground/45 flex h-full items-center justify-center text-[13px]">
                      Starting browser…
                    </div>
                  )}
                </div>
              </>
            ) : active?.kind === "desktop" ? (
              <div className="bg-foreground/[0.03] relative min-h-0 flex-1">
                {desktopViewUrl ? (
                  <iframe
                    title={active.title || "Desktop"}
                    src={desktopViewUrl}
                    className="absolute inset-0 h-full w-full border-0"
                    referrerPolicy="no-referrer"
                    allow="autoplay; clipboard-read; clipboard-write"
                  />
                ) : (
                  <div className="text-foreground/45 flex h-full items-center justify-center text-[13px]">
                    Starting desktop…
                  </div>
                )}
              </div>
            ) : active?.kind === "library" ? (
              <CanvasLibraryPanel />
            ) : doc ? (
              <CanvasSplitBody
                writing={doc.running}
                className={cn(
                  "min-h-0 flex-1",
                  isEditableCanvasPath(doc.path) && "p-0",
                )}
              >
                {saveError ? (
                  <p className="text-destructive px-4 pt-2 text-[12px]">
                    {saveError}
                  </p>
                ) : null}
                <CanvasFilePreview
                  path={doc.path}
                  content={doc.content}
                  editable={isEditableCanvasPath(doc.path)}
                  onChange={(next) => {
                    updateDocument(doc.id, {
                      content: next,
                      note: null,
                      dirty: true,
                    });
                  }}
                />
              </CanvasSplitBody>
            ) : (
              <CanvasStartPage />
            )}
          </div>
        )}
      </div>
    </SubagentRunsProvider>
  );
}

function EveErrorToast({
  prewarmError,
  hasClientError,
}: {
  prewarmError?: Error;
  hasClientError: boolean;
}) {
  const eveError = useEveError();
  const events = useEveEvents();
  const sessionId = useEveSession()?.sessionId;
  const reading = useAuiState((s) => s.thread.isRunning || s.thread.isLoading);
  const [dismissedError, setDismissedError] = useState<Error>();
  const [dismissedEmpty, setDismissedEmpty] = useState<string>();
  const emptyTurn = useMemo(
    () => !eveError && !hasClientError && sessionId && !reading ? latestEmptyReply(events) : undefined,
    [eveError, events, hasClientError, reading, sessionId],
  );
  if (hasClientError) return null;
  if (eveError) {
    // Dead-session recovery remounts silently — don't flash the inactive error.
    if (eveError === dismissedError || eveError === prewarmError ||
        isEveSessionInactive(eveError) || isTransportError(eveError)) return null;
    return <ErrorToast message={eveError.message} onDismiss={() => setDismissedError(eveError)} />;
  }
  const emptyKey = emptyTurn ? `${sessionId}:${emptyTurn}` : undefined;
  if (!emptyKey || emptyKey === dismissedEmpty) return null;
  return <ErrorToast message={EMPTY_REPLY_NOTICE} onDismiss={() => setDismissedEmpty(emptyKey)} />;
}

const WEB_ATTENTION_HEARTBEAT_MS = 10_000;

/**
 * Tell the server this tab is watching the open chat so mobile alert
 * banners stay quiet. Background / hidden / unmount posts background
 * immediately so a reply a second later still alerts the phone.
 */
function WebAttentionHeartbeat({
  chatId,
}: {
  readonly chatId: string | null;
}) {
  const session = useEveSession();
  const sessionId = session?.sessionId ?? null;
  const chatIdRef = useRef(chatId);
  const sessionIdRef = useRef(sessionId);
  chatIdRef.current = chatId;
  sessionIdRef.current = sessionId;

  useEffect(() => {
    const post = (state: "active" | "background") => {
      void postWebAttention({
        state,
        chatId: chatIdRef.current,
        sessionId: sessionIdRef.current,
      });
    };

    const sync = () => {
      if (document.visibilityState === "hidden") {
        post("background");
        return;
      }
      post("active");
    };

    const onPageHide = () => post("background");

    sync();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        post("active");
      }
    }, WEB_ATTENTION_HEARTBEAT_MS);

    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", onPageHide);
      post("background");
    };
  }, []);

  // Refresh chat / session on the live row without flipping to background.
  useEffect(() => {
    if (document.visibilityState !== "visible") {
      return;
    }
    void postWebAttention({
      state: "active",
      chatId,
      sessionId,
    });
  }, [chatId, sessionId]);

  return null;
}
