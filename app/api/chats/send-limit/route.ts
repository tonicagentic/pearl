import { NextResponse } from "next/server";

import { assertChatMessageLength } from "@/lib/chat/limits";
import { getChatRateLimitConfig } from "@/lib/chat/rate-limit-config";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/** Mobile/web REST parity for prepareSend rate limits (Bearer-safe). */
export async function POST(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ allowed: true as const });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    readonly message?: unknown;
  };
  const message =
    typeof body.message === "string" ? body.message : undefined;

  try {
    if (message) {
      assertChatMessageLength(message);
    }
    const limits = getChatRateLimitConfig();
    await enforceRateLimit({
      key: viewer.id,
      limit: limits.send.limit,
      prefix: "chat:send",
      windowSeconds: limits.send.windowSeconds,
    });
    return NextResponse.json({ allowed: true as const });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json({
        allowed: false as const,
        message: error.message,
        retryAfter: error.retryAfter,
      });
    }
    throw error;
  }
}
