import { randomUUID } from "node:crypto";
import {
  gateway,
  hasToolCall,
  stepCountIs,
  streamText,
} from "ai";
import { after, NextResponse } from "next/server";

import {
  gatewayPolicyForPinnedModel,
  PEARL_QUICK_FALLBACK,
  PEARL_QUICK_MODEL,
  PEARL_ROUTINE_GATEWAY_OPTIONS,
} from "@/agent/model-router";
import { resolveClientModelKey } from "@/agent/model-selection";
import { maybeUpgradeChatTitle } from "@/lib/chat/generate-title";
import {
  createLocalChatTools,
  LOCAL_CHAT_TOOL_LABELS,
} from "@/lib/chat/local-chat-tools";
import { QUICK_PATH_SYSTEM_PROMPT } from "@/lib/chat/quick-path-prompt";
import {
  detectTrailingRepetition,
  resolveQuickStepPolicy,
} from "@/lib/chat/stream-repeat-guard";
import { toQuickTurns, type QuickTurn } from "@/lib/chat/quick-turns";
import { createFallbackTitle } from "@/lib/chat/title";
import {
  assertCanSpend,
  recordUsage,
  releaseReservation,
} from "@/lib/billing/ledger";
import {
  createChat,
  getChatForUser,
  saveQuickTurnsForUser,
} from "@/lib/db/queries";
import {
  canUseQuickPath,
  classifyPearlHeuristic,
  QUICK_PATH_MODEL_HISTORY_TURNS,
} from "@/lib/pearl-lane";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const maxDuration = 60;

type HistoryMessage = {
  readonly role: "user" | "assistant";
  readonly content: string;
};

function encodeEvent(event: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

function toolLabel(toolName: string): string {
  return LOCAL_CHAT_TOOL_LABELS[toolName] ?? "Working";
}

export async function POST(request: Request) {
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
    readonly historyTurns?: number;
    readonly model?: string | null;
  } | null;

  const pinnedModel = resolveClientModelKey(body?.model);
  const quickModelId = pinnedModel?.model ?? PEARL_QUICK_MODEL;

  const message = typeof body?.message === "string" ? body.message.trim() : "";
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

  const [rl, spendGate, chatRow] = await Promise.all([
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
    requestedChatId
      ? getChatForUser(requestedChatId, viewer.id)
      : createChat(viewer.id),
  ]);
  rateLimitResult = rl;
  gate = spendGate;
  if (requestedChatId) {
    existingChat = chatRow as Awaited<ReturnType<typeof getChatForUser>>;
  } else {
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
  } else {
    // Session-free quick answers must not set pendingUserMessage — that marker
    // is for Carry-out / Eve auto-send and would re-send the same turn after
    // selectChat, duplicating the quick pair in the thread.
    chatId = createdChat!.id;
  }

  // Full quickTurns stay stored; only a trailing window goes to the mini model.
  const modelHistory = existingTurns.slice(-historyWindow);
  const historyMessages: HistoryMessage[] = modelHistory.map((turn) => ({
    role: turn.role,
    content: turn.text,
  }));
  historyMessages.push({ role: "user", content: message });

  type PostStreamWork = {
    readonly chatId: string;
    readonly firstUserText: string;
    readonly runId: string;
    readonly usagePromise: PromiseLike<unknown>;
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
      maybeUpgradeChatTitle({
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
            modelId: quickModelId,
            inputTokens: usageRecord?.inputTokens ?? null,
            outputTokens: usageRecord?.outputTokens ?? null,
            chatId: work.chatId,
          },
        });
      }),
    ]);
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let text = "";
      let escalated = false;
      let repetitionTripped = false;
      let needsStepSeparator = false;
      const runId = randomUUID();
      const streamAbort = new AbortController();
      const onRequestAbort = () => streamAbort.abort();
      if (request.signal.aborted) {
        streamAbort.abort();
      } else {
        request.signal.addEventListener("abort", onRequestAbort, {
          once: true,
        });
      }

      try {
        const lane = classifyPearlHeuristic(message);
        const gatewayOptions = pinnedModel
          ? {
              ...gatewayPolicyForPinnedModel(pinnedModel.model),
              tags: ["pinned", `model:${pinnedModel.key}`, "agent:pearl", "path:quick"],
            }
          : {
              // Mini has no US zone pin; ZDR only. Muse Spark is the fallback if
              // the primary is unavailable.
              ...PEARL_ROUTINE_GATEWAY_OPTIONS,
              models: [PEARL_QUICK_FALLBACK],
              tags: ["auto:mini", "agent:pearl", "path:quick"],
            };
        const result = streamText({
          model: gateway(quickModelId),
          ...(pinnedModel?.reasoning ? { reasoning: pinnedModel.reasoning } : {}),
          system: QUICK_PATH_SYSTEM_PROMPT,
          messages: historyMessages,
          maxOutputTokens:
            pinnedModel?.reasoning === "high"
              ? 8192
              : pinnedModel
                ? 4096
                : 2048,
          abortSignal: streamAbort.signal,
          tools: createLocalChatTools({
            userId: viewer.id,
            authMode: setupStatus.authMode,
            chatProjectId,
          }),
          // Allow list → read (e.g. project files) then answer.
          stopWhen: [hasToolCall("escalate"), stepCountIs(4)],
          prepareStep: ({ stepNumber, steps }) => {
            const toolRounds = steps.filter(
              (step) => (step.toolCalls?.length ?? 0) > 0,
            ).length;
            return resolveQuickStepPolicy({ lane, stepNumber, toolRounds });
          },
          providerOptions: {
            gateway: gatewayOptions,
          },
        });

        for await (const part of result.fullStream) {
          if (part.type === "start-step") {
            if (text.trim().length > 0) {
              needsStepSeparator = true;
            }
          } else if (part.type === "text-delta") {
            const rawDelta =
              "text" in part && typeof part.text === "string"
                ? part.text
                : "delta" in part && typeof part.delta === "string"
                  ? part.delta
                  : "";
            if (!rawDelta) continue;
            let delta = rawDelta;
            if (needsStepSeparator) {
              needsStepSeparator = false;
              if (!text.endsWith("\n\n") && !delta.startsWith("\n")) {
                delta = `\n\n${delta}`;
              }
            }
            const candidateText = text + delta;
            const repeatCheck = detectTrailingRepetition(candidateText);
            if (repeatCheck.tripped) {
              repetitionTripped = true;
              text = repeatCheck.cleanText;
              streamAbort.abort();
              break;
            }
            text = candidateText;
            controller.enqueue(
              encodeEvent({ type: "text-delta", delta }),
            );
          } else if (part.type === "tool-call") {
            const toolName =
              "toolName" in part && typeof part.toolName === "string"
                ? part.toolName
                : "tool";
            if (toolName === "escalate") {
              // Always honor escalate — the prompt says "write nothing else".
              // Models sometimes stream a short monologue before the tool call;
              // keeping that text as the answer leaks internal reasoning.
              escalated = true;
              controller.enqueue(encodeEvent({ type: "escalate" }));
              continue;
            }
            controller.enqueue(
              encodeEvent({
                type: "tool-start",
                toolName,
                label: toolLabel(toolName),
              }),
            );
          } else if (part.type === "tool-result") {
            const toolName =
              "toolName" in part && typeof part.toolName === "string"
                ? part.toolName
                : "tool";
            if (toolName === "escalate") continue;
            controller.enqueue(
              encodeEvent({
                type: "tool-end",
                toolName,
                label: toolLabel(toolName),
              }),
            );
          }
        }

        if (escalated || request.signal.aborted) {
          await releaseGateIfNeeded();
          resolvePostStream(null);
          controller.close();
          return;
        }

        const reply = text.trim();
        if (!reply) {
          await releaseGateIfNeeded();
          resolvePostStream(null);
          controller.enqueue(
            encodeEvent({
              type: "error",
              message: repetitionTripped
                ? "Quick path detected a repeated response."
                : "Quick path returned an empty reply.",
            }),
          );
          controller.close();
          return;
        }

        const appended = toQuickTurns(
          chatId,
          [
            { role: "user", text: message },
            { role: "assistant", text: reply },
          ],
          existingTurns.length,
        );
        const nextTurns = [...existingTurns, ...appended];
        await saveQuickTurnsForUser({
          chatId,
          userId: viewer.id,
          turns: nextTurns,
        });

        const firstUserText =
          nextTurns.find((turn) => turn.role === "user")?.text ?? message;
        const immediateTitle =
          existingTurns.length === 0 ? createFallbackTitle(firstUserText) : undefined;

        controller.enqueue(
          encodeEvent({
            type: "done",
            turns: nextTurns,
            chatId,
            ...(immediateTitle ? { title: immediateTitle } : {}),
          }),
        );
        resolvePostStream({
          chatId,
          firstUserText,
          runId,
          usagePromise: result.usage,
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
        console.error("[quick-path]", error);
        controller.enqueue(
          encodeEvent({
            type: "error",
            message:
              error instanceof Error ? error.message : "Quick path failed.",
          }),
        );
        controller.close();
      } finally {
        request.signal.removeEventListener("abort", onRequestAbort);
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
