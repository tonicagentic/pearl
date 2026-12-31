import { randomUUID } from "node:crypto";

import {
  assertCanSpend,
  recordUsage,
  releaseReservation,
} from "@/lib/billing/ledger";
import { desktopError, desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { desktopModel, grantError, isGrantRequest, verifyGrant } from "../../grants/grant";

export const maxDuration = 300;

const GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions";
const allowedFields = [
  "messages", "tools", "tool_choice", "temperature", "max_tokens", "max_completion_tokens",
  "stream", "stream_options", "stop", "top_p", "presence_penalty", "frequency_penalty",
  "response_format", "reasoning_effort",
] as const;

function gatewayKey() {
  return process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim() || "";
}

export async function POST(request: Request) {
  const scope = isGrantRequest(request) ? await verifyGrant(request) : await desktopScope(request, {
    unauthorized: "Sign in to use Pearl models on This Mac.",
    unavailable: "Pearl inference is unavailable.",
  });
  if (scope instanceof Response) return scope;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return desktopError("A chat completions body is required.", 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return desktopError("A chat completions body is required.", 400);
  }

  const requested = request.headers.get("x-pearl-model") ?? (typeof body.model === "string" ? body.model : "");
  if ("model" in scope && (requested !== scope.model || body.model !== scope.model)) return grantError();
  const resolved = desktopModel(requested);
  if (!resolved) return desktopError("Unknown model.", 400);

  try {
    await enforceRateLimit({ prefix: "desktop-inference", key: scope.accountId, limit: 40, windowSeconds: 60 });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ error: error.message }, {
        status: 429,
        headers: { ...privateHeaders, "Retry-After": String(error.retryAfter) },
      });
    }
    throw error;
  }

  const gate = await assertCanSpend({ userId: scope.accountId, reason: "desktop-inference" });
  if (!gate.ok) return desktopError("Billing required.", 402);

  const apiKey = gatewayKey();
  if (!apiKey) {
    await releaseReservation(gate.reservationId).catch(() => {});
    return desktopError("Pearl inference is unavailable.", 503);
  }

  const payload: Record<string, unknown> = { model: resolved.model, stream: body.stream !== false };
  for (const field of allowedFields) {
    if (body[field] !== undefined) payload[field] = body[field];
  }
  if (resolved.reasoning && payload.reasoning_effort === undefined) {
    payload.reasoning_effort = resolved.reasoning;
  }

  const runId = randomUUID();
  let upstream: Response;
  try {
    upstream = await fetch(GATEWAY, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    await releaseReservation(gate.reservationId).catch(() => {});
    return desktopError("Pearl inference is unavailable.", 503);
  }

  if (!upstream.ok || !upstream.body) {
    await releaseReservation(gate.reservationId).catch(() => {});
    const text = await upstream.text().catch(() => "");
    return new Response(text || JSON.stringify({ error: "Pearl inference failed." }), {
      status: upstream.status || 502,
      headers: { ...privateHeaders, "content-type": upstream.headers.get("content-type") ?? "application/json" },
    });
  }

  const decoder = new TextDecoder();
  let usage: { costUsd?: number; inputTokens?: number; outputTokens?: number } = {};
  const reader = upstream.body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        await recordUsage({
          idempotencyKey: `desktop-inference:${runId}`,
          userId: scope.accountId,
          source: "model",
          costUsd: usage.costUsd ?? 0,
          reservationId: gate.reservationId,
          metadata: {
            path: "desktop-inference",
            modelId: resolved.model,
            modelKey: resolved.key,
            inputTokens: usage.inputTokens ?? null,
            outputTokens: usage.outputTokens ?? null,
          },
        }).catch(() => {});
        return;
      }
      controller.enqueue(value);
      const text = decoder.decode(value, { stream: true });
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const parsed = JSON.parse(data) as {
            usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; costUsd?: number };
          };
          if (parsed.usage) {
            usage = {
              costUsd: parsed.usage.costUsd ?? parsed.usage.cost ?? usage.costUsd,
              inputTokens: parsed.usage.prompt_tokens ?? usage.inputTokens,
              outputTokens: parsed.usage.completion_tokens ?? usage.outputTokens,
            };
          }
        } catch {
          // Partial SSE chunks are ignored until a complete JSON payload arrives.
        }
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
      releaseReservation(gate.reservationId).catch(() => {});
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...privateHeaders,
      "content-type": upstream.headers.get("content-type") ?? "text/event-stream",
    },
  });
}
