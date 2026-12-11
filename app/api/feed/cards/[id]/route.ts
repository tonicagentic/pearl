import { NextResponse } from "next/server";

import { patchActionCard } from "@/lib/feed/action-cards";
import type { FeedActionStatus } from "@/lib/db/schema";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

const ACTIONS = new Set([
  "snooze",
  "dismiss",
  "done",
  "mark_running",
  "pending",
]);

type PatchBody = {
  readonly action?: string;
  readonly snoozeUntil?: string;
  readonly chatId?: string | null;
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Feed is unavailable." },
      { status: 503, headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to update Feed cards." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "feed-card",
      key: viewer.id,
      limit: 60,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { ...PRIVATE, "Retry-After": String(error.retryAfter) },
        },
      );
    }
    throw error;
  }

  const { id } = await context.params;
  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: PRIVATE },
    );
  }

  const action = body.action ?? "";
  if (!ACTIONS.has(action)) {
    return NextResponse.json(
      { error: "action must be snooze, dismiss, done, mark_running, or pending." },
      { status: 400, headers: PRIVATE },
    );
  }

  let status: FeedActionStatus;
  let scheduledFor: Date | null | undefined;

  switch (action) {
    case "snooze": {
      status = "snoozed";
      const until = body.snoozeUntil
        ? new Date(body.snoozeUntil)
        : new Date(Date.now() + 4 * 60 * 60 * 1000);
      if (Number.isNaN(until.getTime())) {
        return NextResponse.json(
          { error: "snoozeUntil must be an ISO date." },
          { status: 400, headers: PRIVATE },
        );
      }
      scheduledFor = until;
      break;
    }
    case "dismiss":
      status = "dismissed";
      break;
    case "done":
      status = "done";
      break;
    case "mark_running":
      status = "running";
      break;
    default:
      status = "pending";
      break;
  }

  const updated = await patchActionCard(viewer.id, id, {
    status,
    scheduledFor,
    chatId: body.chatId,
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Card not found." },
      { status: 404, headers: PRIVATE },
    );
  }

  return NextResponse.json(
    {
      card: {
        id: updated.id,
        status: updated.status,
        scheduledFor: updated.scheduledFor?.toISOString() ?? null,
        chatId: updated.chatId,
        updatedAt: updated.updatedAt.toISOString(),
      },
    },
    { headers: PRIVATE },
  );
}
