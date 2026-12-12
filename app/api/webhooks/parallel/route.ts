import { NextResponse } from "next/server";

import { verifyParallelWebhookSignature } from "@/lib/agent/parallel-api";

export const runtime = "nodejs";

/**
 * Signed webhook receiver for Parallel Web Monitor events
 * (`monitor.event.detected`).
 *
 * Verifies the HMAC-SHA256 signature against `PARALLEL_WEBHOOK_SECRET` before
 * acknowledging delivery.
 */
export async function POST(request: Request) {
  const secret = process.env.PARALLEL_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "PARALLEL_WEBHOOK_SECRET is not configured." },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  const signatureHeader =
    request.headers.get("webhook-signature") ??
    request.headers.get("x-parallel-signature");
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");

  const valid = verifyParallelWebhookSignature({
    rawBody,
    signatureHeader,
    webhookId,
    webhookTimestamp,
    secret,
  });

  if (!valid) {
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 401 },
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 },
    );
  }

  const eventType =
    typeof payload.type === "string" ? payload.type : "unknown";
  const monitorId =
    typeof payload.monitor_id === "string"
      ? payload.monitor_id
      : typeof (payload.data as Record<string, unknown> | undefined)
            ?.monitor_id === "string"
        ? ((payload.data as Record<string, unknown>).monitor_id as string)
        : null;

  console.info("[webhooks/parallel] received", {
    eventType,
    monitorId,
    webhookId,
  });

  return NextResponse.json({
    ok: true,
    received: eventType,
    monitorId,
  });
}
