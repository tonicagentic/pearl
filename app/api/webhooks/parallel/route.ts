import { NextResponse } from "next/server";

import { verifyParallelWebhookSignature } from "@/lib/agent/parallel-api";
import { sendUserAlert } from "@/lib/email/alerts";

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
  const data =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : {};
  const metadata =
    data.metadata && typeof data.metadata === "object"
      ? (data.metadata as Record<string, unknown>)
      : payload.metadata && typeof payload.metadata === "object"
        ? (payload.metadata as Record<string, unknown>)
        : {};
  const userId =
    typeof metadata.userId === "string" ? metadata.userId.trim() : "";

  console.info("[webhooks/parallel] received", {
    eventType,
    monitorId,
    webhookId,
  });

  if (eventType === "monitor.event.detected" && monitorId && userId) {
    const label =
      typeof metadata.label === "string" && metadata.label.trim()
        ? metadata.label.trim()
        : "Web monitor";
    const summaryValue =
      typeof data.summary === "string"
        ? data.summary
        : typeof data.result === "string"
          ? data.result
          : "A monitored page or result changed.";
    try {
      await sendUserAlert({
        userId,
        eventKey: `parallel:${webhookId || monitorId}:${eventType}`,
        template: "monitor.detected",
        variables: {
          monitorName: label,
          summary: summaryValue.slice(0, 500),
          resultUrl: "https://pearl.diy/",
        },
      });
    } catch (error) {
      console.error("[webhooks/parallel] alert email failed", error);
    }
  }

  return NextResponse.json({
    ok: true,
    received: eventType,
    monitorId,
  });
}
