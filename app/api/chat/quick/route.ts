import { randomUUID } from "node:crypto";
import {
  gateway,
  hasToolCall,
  stepCountIs,
  streamText,
} from "ai";
import { NextResponse } from "next/server";

import {
  PEARL_QUICK_FALLBACK,
  PEARL_QUICK_MODEL,
  PEARL_ROUTINE_GATEWAY_OPTIONS,
} from "@/agent/model-router";
import { maybeUpgradeChatTitle } from "@/lib/chat/generate-title";
import {
  createLocalChatTools,
  LOCAL_CHAT_TOOL_LABELS,
} from "@/lib/chat/local-chat-tools";
import { QUICK_PATH_SYSTEM_PROMPT } from "@/lib/chat/quick-path-prompt";
import { toQuickTurns, type QuickTurn } from "@/lib/chat/quick-turns";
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

  try {
    await enforceRateLimit({
      prefix: "chat-quick",
      key: viewer.id,
      limit: 40,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        { status: 429, headers: { "Retry-After": String(error.retryAfter) } },
      );
    }
    throw error;
  }

  const body = (await request.json().catch(() => null)) as {
    readonly chatId?: string | null;
    readonly message?: string;
    readonly historyTurns?: number;
  } | null;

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

  let chatId = typeof body?.chatId === "string" ? body.chatId.trim() : "";
  let existingTurns: QuickTurn[] = [];
  let chatProjectId: string | null = null;

  if (chatId) {
    const chat = await getChatForUser(chatId, viewer.id);
    if (!chat) {
      return NextResponse.json({ error: "Chat not found." }, { status: 404 });
    }
    if (
      !canUseQuickPath({
        text: message,
        hasEveSession: Boolean(chat.session),
        hasAttachments: false,
        hasCustomAgent: Boolean(chat.customAgent),
        hasRemoteAgent: Boolean(chat.remoteAgentId),
        hasProject: Boolean(chat.projectId),
        hasPinnedModel: false,
        quickTurnCount: chat.quickTurns.length,
      })
    ) {
      return NextResponse.json(
        { error: "Not eligible for quick path.", escalate: true },
        { status: 409 },
      );
    }
    existingTurns = [...chat.quickTurns];
    chatProjectId = chat.projectId ?? null;
  } else {
    if (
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
    // Session-free quick answers must not set pendingUserMessage — that marker
    // is for Carry-out / Eve auto-send and would re-send the same turn after
    // selectChat, duplicating the quick pair in the thread.
    const created = await createChat(viewer.id);
    chatId = created.id;
  }

  const gate = await assertCanSpend({
    userId: viewer.id,
    reason: "quick-path",
  });
  if (!gate.ok) {
    return NextResponse.json(
      { error: "Billing required.", reason: gate.reason },
      { status: 402 },
    );
  }

  // Full quickTurns stay stored; only a trailing window goes to the mini model.
  const modelHistory = existingTurns.slice(-historyWindow);
  const historyMessages: HistoryMessage[] = modelHistory.map((turn) => ({
    role: turn.role,
    content: turn.text,
  }));
  historyMessages.push({ role: "user", content: message });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let text = "";
      let escalated = false;
      const runId = randomUUID();

      try {
        const lane = classifyPearlHeuristic(message);
        const result = streamText({
          model: gateway(PEARL_QUICK_MODEL),
          system: QUICK_PATH_SYSTEM_PROMPT,
          messages: historyMessages,
          tools: createLocalChatTools({
            userId: viewer.id,
            authMode: setupStatus.authMode,
            chatProjectId,
          }),
          // Allow list → read (e.g. project files) then answer.
          stopWhen: [hasToolCall("escalate"), stepCountIs(4)],
          prepareStep: ({ stepNumber, steps }) => {
            // Chitchat / drafting: no mail/web/weather — escalate only.
            if (stepNumber === 0 && (lane === "voice" || lane === "think")) {
              return {
                activeTools: ["escalate"] as const,
                toolChoice: "auto" as const,
              };
            }
            // After two tool rounds: answer instead of longer chains.
            const toolRounds = steps.filter(
              (step) => (step.toolCalls?.length ?? 0) > 0,
            ).length;
            if (stepNumber > 0 && toolRounds >= 2) {
              return { toolChoice: "none" as const };
            }
            return {};
          },
          providerOptions: {
            gateway: {
              // Mini has no US zone pin; ZDR only. Muse Spark is the fallback if
              // the primary is unavailable.
              ...PEARL_ROUTINE_GATEWAY_OPTIONS,
              models: [PEARL_QUICK_FALLBACK],
              tags: ["auto:mini", "agent:pearl", "path:quick"],
            },
          },
        });

        for await (const part of result.fullStream) {
          if (part.type === "text-delta") {
            const delta =
              "text" in part && typeof part.text === "string"
                ? part.text
                : "delta" in part && typeof part.delta === "string"
                  ? part.delta
                  : "";
            if (!delta) continue;
            text += delta;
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

        if (escalated) {
          if (gate.reservationId && gate.reservationId !== "noop") {
            await releaseReservation(gate.reservationId);
          }
          controller.close();
          return;
        }

        const reply = text.trim();
        if (!reply) {
          controller.enqueue(
            encodeEvent({
              type: "error",
              message: "Quick path returned an empty reply.",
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
        const upgradedTitle = await maybeUpgradeChatTitle({
          chatId,
          userId: viewer.id,
          firstUserText,
        });

        const usage = await result.usage;
        const usageRecord = usage as unknown as {
          readonly costUsd?: number;
          readonly inputTokens?: number;
          readonly outputTokens?: number;
        };
        const costUsd =
          typeof usageRecord.costUsd === "number" ? usageRecord.costUsd : 0;

        await recordUsage({
          idempotencyKey: `quick:${runId}`,
          userId: viewer.id,
          source: "model",
          costUsd,
          reservationId: gate.reservationId,
          metadata: {
            path: "quick",
            modelId: PEARL_QUICK_MODEL,
            inputTokens: usageRecord.inputTokens ?? null,
            outputTokens: usageRecord.outputTokens ?? null,
            chatId,
          },
        });

        controller.enqueue(
          encodeEvent({
            type: "done",
            turns: nextTurns,
            chatId,
            ...(upgradedTitle ? { title: upgradedTitle } : {}),
          }),
        );
        controller.close();
      } catch (error) {
        console.error("[quick-path]", error);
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
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
