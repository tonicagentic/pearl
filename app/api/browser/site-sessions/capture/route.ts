import { NextResponse } from "next/server";

import { ensureBrowserSession } from "@/lib/browser/session";
import { captureAndSaveSiteSession } from "@/lib/browser/site-session-bridge";
import { normalizeSiteDomain } from "@/lib/browser/site-sessions";
import { getChatForUser } from "@/lib/db/queries";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * Capture Playwright storageState from the live browser for a chat and
 * encrypt it into browser_site_session. Used by "Save login session" UI.
 */
export async function POST(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Site sessions unavailable." },
      { status: 503, headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to save site logins." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "browser-sites-capture",
      key: viewer.id,
      limit: 10,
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

  let body: { chatId?: string; domain?: string; label?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: PRIVATE },
    );
  }

  if (!body.chatId || !body.domain) {
    return NextResponse.json(
      { error: "chatId and domain are required." },
      { status: 400, headers: PRIVATE },
    );
  }

  const chat = await getChatForUser(body.chatId, viewer.id);
  if (!chat) {
    return NextResponse.json(
      { error: "Chat not found." },
      { status: 404, headers: PRIVATE },
    );
  }

  try {
    const handle = await ensureBrowserSession(chat.id, {
      userId: viewer.id,
    });
    const saved = await captureAndSaveSiteSession({
      userId: viewer.id,
      handle,
      domain: normalizeSiteDomain(body.domain),
      label: body.label,
    });
    return NextResponse.json(
      { ok: true, domain: saved.domain },
      { headers: PRIVATE },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not capture site session.",
      },
      { status: 400, headers: PRIVATE },
    );
  }
}
