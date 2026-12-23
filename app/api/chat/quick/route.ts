import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";

import { shouldForceFreeTierAuto } from "@/agent/model-router";
import { getProfileForPrincipal } from "@/agent/lib/user-profile";
import { maybeUpgradeChatTitle } from "@/lib/chat/generate-title";
import { getChatMessageLengthError, MAX_CHAT_MESSAGE_CHARS } from "@/lib/chat/limits";
import { createLocalChatTools } from "@/lib/chat/local-chat-tools";
import {
  runQuickPathTurn,
  type QuickHistoryMessage,
} from "@/lib/chat/quick-path-runner";
import { toQuickTurns, type QuickTurn } from "@/lib/chat/quick-turns";
import { createFallbackTitle } from "@/lib/chat/title";
import {
  assertCanSpend,
  recordUsage,
  releaseReservation,
} from "@/lib/billing/ledger";
import { getBillingAccess } from "@/lib/billing/accounts";
import {
  createChat,
  getChatForUser,
  saveQuickTurnsForUser,
} from "@/lib/db/queries";
import {
  canUseQuickPath,
  QUICK_PATH_MODEL_HISTORY_TURNS,
} from "@/lib/pearl-lane";
import { loadProfileFacts } from "@/lib/memory/profile-document";
import { searchChatEvidence } from "@/lib/memory/chat-recall";
import { privateFact } from "@/lib/memory/facts";
import { factSections } from "@/lib/memory/relevance";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const maxDuration = 60;

const MEMORY_PRELOAD_TIMEOUT_MS = 600;
const SAVED_CHAT_ONLY_TOOLS = new Set([
  "list_memories", "add_memory", "update_memory", "remove_memory", "get_profile",
  "start_eve_session", "propose_job_handoff",
]);

// A separate envelope keeps old servers from treating a temporary send as a
// normal first message. Only plain text from the live thread is accepted.
const temporaryTurn = z.object({
  message: z.string().trim().min(1).refine(text => !getChatMessageLengthError(text)),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(MAX_CHAT_MESSAGE_CHARS * 2),
  })).max(QUICK_PATH_MODEL_HISTORY_TURNS),
});

async function preloadQuickMemories(
  authMode: string,
  userId: string,
  message: string,
  chatId: string,
): Promise<readonly string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), MEMORY_PRELOAD_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([
      timeout,
      Promise.all([
        loadProfileFacts(authMode, userId),
        getProfileForPrincipal({ principalType: "user", principalId: userId }).catch(() => null),
      ]),
    ]);
    if (!result) return [];
    const [snapshot, identity] = result;
    const name = identity?.profile.displayName;
    const { core, facts } = factSections(snapshot.entries, message, null, typeof name === "string" ? name : null);
    const lines = [core, facts].flatMap(section => section.split("\n")).filter(Boolean);
    if (!chatId || !snapshot.historyEnabled || privateFact(message)) return lines;
    const hits = await Promise.race([timeout, searchChatEvidence({
      userId, chatId, projectId: null, query: message, since: snapshot.historySince ?? undefined,
      excludedChatIds: snapshot.excludedChats, limit: 3,
    }).catch(() => [])]);
    return [...lines, ...(hits ?? []).filter(hit => !privateFact(hit.text)).map(hit =>
      `${hit.date.slice(0, 10)} ${hit.role} [Past chat](/chat/${encodeURIComponent(hit.chatId)}): ${hit.text}`)];
  } catch {
    return [];
  } finally { clearTimeout(timer); }
}

function encodeEvent(event: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

export async function POST(request: Request) {
  // Old binaries only. Updated clients never fall back to this writer.
  if (process.env.PEARL_LEGACY_CHAT === "off") {
    return NextResponse.json({ error: "Update Pearl to continue this chat." }, { status: 426 });
  }
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Unavailable." }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    readonly chatId?: string | null;
    readonly message?: string;
    readonly temporary?: unknown;
    readonly historyTurns?: number;
    readonly model?: string | null;
  } | null;

  const parsed = body?.temporary === undefined ? null : temporaryTurn.safeParse(body.temporary);
  if (parsed && (!parsed.success || body?.chatId != null || body?.message !== undefined)) {
    return NextResponse.json({ error: "Invalid temporary chat." }, { status: 400 });
  }
  const temporary = parsed?.data;
  const message = temporary?.message ?? (typeof body?.message === "string" ? body.message.trim() : "");
  if (!message) {
    return NextResponse.json({ error: "Provide a message." }, { status: 400 });
  }

  const requestedHistory =
    typeof body?.historyTurns === "number" && Number.isFinite(body.historyTurns)
      ? Math.floor(body.historyTurns)
      : QUICK_PATH_MODEL_HISTORY_TURNS;
  const historyWindow = Math.min(
    QUICK_PATH_MODEL_HISTORY_TURNS,
    Math.max(4, requestedHistory),
  );

  const requestedChatId =
    typeof body?.chatId === "string" ? body.chatId.trim() : "";

  if (
    !requestedChatId &&
    !canUseQuickPath({
      text: message,
      hasEveSession: false,
      hasAttachments: false,
      hasCustomAgent: false,
      hasRemoteAgent: false,
      hasProject: false,
      hasPinnedModel: false,
      quickTurnCount: 0,
    })
  ) {
    return NextResponse.json(
      { error: "Not eligible for quick path.", escalate: true },
      { status: 409 },
    );
  }

  // Run rate-limit, spend gate, and chat lookup/creation concurrently so we
  // pay one round-trip before streaming instead of three sequential awaits.
  let rateLimitResult: { readonly ok: true } | { readonly ok: false; readonly error: RateLimitError };
  let gate: Awaited<ReturnType<typeof assertCanSpend>>;
  let existingChat: Awaited<ReturnType<typeof getChatForUser>> | null = null;
  let createdChat: Awaited<ReturnType<typeof createChat>> | null = null;

  const [rl, spendGate, billingAccess, chatRow, preloadedMemories] = await Promise.all([
    enforceRateLimit({
      prefix: "chat-quick",
      key: viewer.id,
      limit: 40,
      windowSeconds: 60,
    })
      .then(() => ({ ok: true as const }))
      .catch((error: unknown) => {
        if (error instanceof RateLimitError) {
          return { ok: false as const, error };
        }
        throw error;
      }),
    assertCanSpend({
      userId: viewer.id,
      reason: "quick-path",
    }),
    getBillingAccess(viewer.id),
    temporary
      ? null
      : requestedChatId
        ? getChatForUser(requestedChatId, viewer.id)
        : createChat(viewer.id),
    temporary || viewer.isAnonymous ? [] : preloadQuickMemories(setupStatus.authMode, viewer.id, message, requestedChatId),
  ]);
  rateLimitResult = rl;
  gate = spendGate;
  const forceFreeTier = shouldForceFreeTierAuto(billingAccess);
  if (requestedChatId) {
    existingChat = chatRow as Awaited<ReturnType<typeof getChatForUser>>;
  } else if (!temporary) {
    createdChat = chatRow as Awaited<ReturnType<typeof createChat>>;
  }

  const releaseGateIfNeeded = async () => {
    if (gate.ok && gate.reservationId && gate.reservationId !== "noop") {
      await releaseReservation(gate.reservationId).catch(() => {});
    }
  };

  if (!rateLimitResult.ok) {
    await releaseGateIfNeeded();
    return NextResponse.json(
      { error: rateLimitResult.error.message },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimitResult.error.retryAfter) },
      },
    );
  }

  if (!gate.ok) {
    return NextResponse.json(
      { error: "Billing required.", reason: gate.reason },
      { status: 402 },
    );
  }

  let chatId = requestedChatId;
  let existingTurns: QuickTurn[] = [];
  let chatProjectId: string | null = null;

  if (requestedChatId) {
    if (!existingChat) {
      await releaseGateIfNeeded();
      return NextResponse.json({ error: "Chat not found." }, { status: 404 });
    }
    if (
      existingChat.kind !== "chat" || existingChat.builtinSpecialistKey ||
      existingChat.eveOnly || existingChat.session || existingChat.pendingUserMessage ||
      !canUseQuickPath({
        text: message,
        hasEveSession: Boolean(existingChat.session),
        hasAttachments: false,
        hasCustomAgent: Boolean(existingChat.customAgent),
        hasRemoteAgent: Boolean(existingChat.remoteAgentId),
        hasProject: Boolean(existingChat.projectId),
        hasPinnedModel: false,
        quickTurnCount: existingChat.quickTurns.length,
      })
    ) {
      await releaseGateIfNeeded();
      return NextResponse.json(
        { error: "Not eligible for quick path.", escalate: true },
        { status: 409 },
      );
    }
    existingTurns = [...existingChat.quickTurns];
    chatProjectId = existingChat.projectId ?? null;
  } else if (!temporary) {
    // Session-free quick answers must not set pendingUserMessage — that marker
    // is for Carry-out / eve auto-send and would re-send the same turn after
    // selectChat, duplicating the quick pair in the thread.
    chatId = createdChat!.id;
  }

  // Full quickTurns stay stored; only a trailing window goes to the mini model.
  const historyMessages: QuickHistoryMessage[] = temporary
    ? temporary.history.slice(-historyWindow)
    : existingTurns.slice(-historyWindow).map((turn) => ({
        role: turn.role,
        content: turn.text,
      }));
  historyMessages.push({ role: "user", content: message });

  type PostStreamWork = {
    readonly chatId: string;
    readonly firstUserText: string;
    readonly runId: string;
    readonly usagePromise: PromiseLike<unknown>;
    readonly modelId: string;
  };
  let resolvePostStream: (work: PostStreamWork | null) => void = () => {};
  let settledPostStream = false;
  const postStreamPromise = new Promise<PostStreamWork | null>((resolve) => {
    resolvePostStream = (work) => {
      if (settledPostStream) return;
      settledPostStream = true;
      resolve(work);
    };
  });

  // Run title upgrade (extra LLM call) and usage ledger recording after the
  // NDJSON response stream closes so the client settles immediately on `done`.
  after(async () => {
    const work = await postStreamPromise;
    if (!work) return;
    await Promise.allSettled([
      !temporary && maybeUpgradeChatTitle({
        chatId: work.chatId,
        userId: viewer.id,
        firstUserText: work.firstUserText,
      }),
      Promise.resolve(work.usagePromise).then((usage) => {
        const usageRecord = usage as unknown as {
          readonly costUsd?: number;
          readonly inputTokens?: number;
          readonly outputTokens?: number;
        };
        const costUsd =
          typeof usageRecord?.costUsd === "number" ? usageRecord.costUsd : 0;
        return recordUsage({
          idempotencyKey: `quick:${work.runId}`,
          userId: viewer.id,
          source: "model",
          costUsd,
          reservationId: gate.reservationId,
          metadata: {
            path: "quick",
            modelId: work.modelId,
            inputTokens: usageRecord?.inputTokens ?? null,
            outputTokens: usageRecord?.outputTokens ?? null,
            ...(!temporary ? { chatId: work.chatId } : {}),
          },
        });
      }),
    ]);
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const runId = randomUUID();

      try {
        const tools = createLocalChatTools({
          userId: viewer.id,
          authMode: setupStatus.authMode,
          chatProjectId,
          memoryTurn: { chatId, turnId: runId, message },
        });
        const turnResult = await runQuickPathTurn({
          messages: historyMessages,
          latestUserMessage: message,
          modelKey: body?.model ?? null,
          forceFreeTier,
          resolveUsage: request.headers.get("x-pearl-benchmark") === "1",
          memories: preloadedMemories,
          abortSignal: request.signal,
          // Do not let a temporary turn save memories or start a saved job.
          tools: temporary || viewer.isAnonymous
            ? Object.fromEntries(Object.entries(tools).filter(([name]) => !SAVED_CHAT_ONLY_TOOLS.has(name)))
            : tools,
          callbacks: {
            onTextDelta: (delta) => {
              controller.enqueue(encodeEvent({ type: "text-delta", delta }));
            },
            onToolStart: (toolName, label) => {
              controller.enqueue(
                encodeEvent({ type: "tool-start", toolName, label }),
              );
            },
            onToolEnd: (toolName, label) => {
              controller.enqueue(
                encodeEvent({ type: "tool-end", toolName, label }),
              );
            },
            onConnectionRequired: (prompt) => {
              controller.enqueue(
                encodeEvent({ type: "connection-required", prompt }),
              );
            },
            onJobHandoff: (handoff) => {
              controller.enqueue(
                encodeEvent({ type: "job-handoff", handoff }),
              );
            },
            onSessionStarted: (session) => {
              controller.enqueue(
                encodeEvent({ type: "session-started", session }),
              );
            },
            onEscalate: () => {
              controller.enqueue(encodeEvent({ type: "escalate" }));
            },
          },
        });

        if (
          turnResult.outcome === "escalate" ||
          turnResult.outcome === "aborted" ||
          request.signal.aborted
        ) {
          await releaseGateIfNeeded();
          resolvePostStream(null);
          try {
            controller.close();
          } catch {
            // Stream already closed by client abort.
          }
          return;
        }

        if (turnResult.outcome === "error" || !turnResult.reply) {
          await releaseGateIfNeeded();
          resolvePostStream(null);
          controller.enqueue(
            encodeEvent({
              type: "error",
              message:
                turnResult.errorMessage ??
                (turnResult.repetitionTripped
                  ? "Quick path detected a repeated response."
                  : "Quick path returned an empty reply."),
            }),
          );
          controller.close();
          return;
        }

        const appended = toQuickTurns(
          temporary ? runId : chatId,
          [
            { role: "user", text: message },
            {
              role: "assistant",
              text: turnResult.reply,
              connectionPrompts: turnResult.connectionPrompts,
              jobHandoff: turnResult.jobHandoff,
              startedSession: turnResult.startedSession,
            },
          ],
          existingTurns.length,
        );
        const nextTurns = [...existingTurns, ...appended];
        if (!temporary) {
          const saved = await saveQuickTurnsForUser({
            chatId,
            userId: viewer.id,
            turns: nextTurns,
          });
          if (!saved) {
            // A second device has moved the thread to eve. Don't report the
            // stale snapshot as saved or ask the client to repeat a paid call.
            resolvePostStream({
              chatId, firstUserText: message, runId,
              usagePromise: turnResult.rawUsagePromise ?? Promise.resolve(null),
              modelId: turnResult.modelId,
            });
            controller.enqueue(encodeEvent({
              type: "error",
              message: "This conversation changed on another device. Reopen it to continue.",
            }));
            controller.close();
            return;
          }
        }

        const firstUserText =
          nextTurns.find((turn) => turn.role === "user")?.text ?? message;
        const immediateTitle =
          !temporary && existingTurns.length === 0 ? createFallbackTitle(firstUserText) : undefined;

        controller.enqueue(
          encodeEvent({
            type: "done",
            ...(turnResult.usage ? { usage: turnResult.usage } : {}),
            turns: nextTurns,
            chatId,
            ...(immediateTitle ? { title: immediateTitle } : {}),
          }),
        );
        resolvePostStream({
          chatId,
          firstUserText,
          runId,
          usagePromise: turnResult.rawUsagePromise ?? Promise.resolve(null),
          modelId: turnResult.modelId,
        });
        controller.close();
      } catch (error) {
        await releaseGateIfNeeded();
        resolvePostStream(null);
        if (request.signal.aborted) {
          try {
            controller.close();
          } catch {
            // Stream already closed by client abort.
          }
          return;
        }
        if (!temporary) console.error("[quick-path]", error);
        controller.enqueue(
          encodeEvent({
            type: "error",
            message:
              error instanceof Error ? error.message : "Quick path failed.",
          }),
        );
        controller.close();
      }
    },
    cancel() {
      resolvePostStream(null);
      void releaseGateIfNeeded();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
