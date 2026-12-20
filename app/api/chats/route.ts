import { NextResponse } from "next/server";
import { assertChatMessageLength } from "@/lib/chat/limits";
import { getChatRateLimitConfig } from "@/lib/chat/rate-limit-config";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { createChat, InvalidChatDestination, listChatsPageByUser } from "@/lib/db/queries";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { isWorkMode } from "@/lib/work-mode";
import { chatListResponse } from "@/app/api/chats/response";

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ chats: [], nextCursor: null });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ chats: [], nextCursor: null }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const specialistRaw = searchParams.get("builtinSpecialistKey");
  if (specialistRaw && !isBuiltinSpecialistSlug(specialistRaw)) {
    return NextResponse.json(
      { error: "Unknown builtin specialist." },
      { status: 400 },
    );
  }
  const modeRaw = searchParams.get("mode")?.trim();
  if (modeRaw && modeRaw !== "quick" && modeRaw !== "durable") {
    return NextResponse.json(
      { error: "Invalid chat list mode." },
      { status: 400 },
    );
  }
  const mode =
    modeRaw === "quick" || modeRaw === "durable" ? modeRaw : undefined;
  const page = await listChatsPageByUser(
    viewer.id,
    searchParams.get("cursor"),
    specialistRaw || mode
      ? {
          ...(specialistRaw ? { builtinSpecialistKey: specialistRaw } : {}),
          ...(mode ? { mode } : {}),
        }
      : undefined,
  );

  return NextResponse.json(chatListResponse(page));
}

// Mobile Bearer auth is visible to Route Handlers via headers(), but nested
// "use server" actions can lose that request context and throw "Sign in…",
// which used to surface as an opaque 500 mid-send. Keep create in the route.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    readonly pendingUserMessage?: string;
    readonly projectId?: string | null;
    readonly businessEntityId?: string | null;
    readonly goalId?: string | null;
    readonly builtinSpecialistKey?: string | null;
    readonly workMode?: unknown;
  };

  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Database persistence is not enabled." },
      { status: 503 },
    );
  }
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  }

  try {
    if (body.pendingUserMessage) {
      assertChatMessageLength(body.pendingUserMessage);
    }
    const specialistKey = body.builtinSpecialistKey?.trim() || null;
    if (specialistKey && !isBuiltinSpecialistSlug(specialistKey)) {
      return NextResponse.json(
        { error: "Unknown builtin specialist." },
        { status: 400 },
      );
    }
    if (body.workMode !== undefined && !isWorkMode(body.workMode)) {
      return NextResponse.json({ error: "Invalid work mode." }, { status: 400 });
    }
    const limits = getChatRateLimitConfig();
    await enforceRateLimit({
      key: viewer.id,
      limit: limits.create.limit,
      prefix: "chat:create",
      windowSeconds: limits.create.windowSeconds,
    });
    const created = await createChat(viewer.id, {
      pendingUserMessage: body.pendingUserMessage,
      projectId: body.projectId,
      businessEntityId: body.businessEntityId,
      goalId: body.goalId,
      builtinSpecialistKey: specialistKey,
      workMode: body.workMode,
    });
    return NextResponse.json({ chat: created });
  } catch (error) {
    if (error instanceof InvalidChatDestination) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message, retryAfter: error.retryAfter },
        { status: 429 },
      );
    }
    if (error instanceof Error && error.message === "Sign in to continue.") {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    throw error;
  }
}
