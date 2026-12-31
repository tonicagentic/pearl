import { prepareChat, prepareChatInput } from "@/lib/db/prepare-chat";
import { getChatRateLimitConfig } from "@/lib/chat/rate-limit-config";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { captureProductEvent } from "@/lib/observability/product-events";
import { attachPostHogSpanIdentity, flushPearlTracing, withPearlSpan } from "@/lib/observability/otel";
import { getSetupStatus } from "@/lib/setup";
import { assertCloudSandboxAccess, CloudSandboxPlanError } from "@/lib/billing/cloud-sandbox";
import { ProjectCodeError } from "@/lib/coder/project-code-model";
import {
  EveSessionBootstrapError,
  prewarmBoundEveSession,
  serverChatArchiveEnabled,
} from "@/lib/chat/eve-session-bootstrap";
import { after } from "next/server";

/** Database-backed sends only. Preparing a writer must never start a model
 * call; the client submits the message once through its existing eve store. */
export async function POST(request: Request) {
  const status = await getSetupStatus();
  if (!status.appReady || status.storageMode !== "database") {
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(status, request.headers);
  if (!viewer) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const parsed = prepareChatInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid message or chat." }, { status: 400 });
  const input = parsed.data;
  const serverBound = input.sessionBinding === "server";
  if (serverBound && !serverChatArchiveEnabled()) {
    return Response.json({ error: "Server chat binding is unavailable.", code: "chat_binding_disabled" }, { status: 503 });
  }
  const cloudCode = input.codeWorkspace || input.sandbox?.kind === "code";
  if (cloudCode && viewer.isAnonymous) {
    return Response.json({ error: "Sign in to use Cloud Code." }, { status: 401 });
  }
  const limits = getChatRateLimitConfig();
  try {
    const base = { key: viewer.id, requestId: input.requestId };
    await Promise.all([
      enforceRateLimit({
        ...base,
        limit: limits.send.limit,
        windowSeconds: limits.send.windowSeconds,
        prefix: "chat:send",
      }),
      !input.chatId && enforceRateLimit({
        ...base,
        limit: limits.create.limit,
        windowSeconds: limits.create.windowSeconds,
        prefix: "chat:create",
      }),
    ]);
  } catch (error) {
    if (!(error instanceof RateLimitError)) throw error;
    return Response.json({ allowed: false, message: error.message, retryAfter: error.retryAfter });
  }
  attachPostHogSpanIdentity(request.headers);
  let chat;
  try {
    if (cloudCode) await assertCloudSandboxAccess(viewer.id);
    chat = await withPearlSpan("chat.send", {}, () => prepareChat(
      viewer.id, input, request.signal,
      serverBound ? (signal) => prewarmBoundEveSession(viewer.id, request.headers, signal) : undefined,
    ));
  } catch (error) {
    if (error instanceof EveSessionBootstrapError) {
      return Response.json({ error: error.message, code: "eve_bootstrap_unavailable" }, { status: 503 });
    }
    if (!(error instanceof ProjectCodeError || error instanceof CloudSandboxPlanError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (!chat) return Response.json({ error: "Chat changed or unavailable. Reopen it before sending." }, { status: 409 });
  captureProductEvent({
    event: "chat_message_sent",
    distinctId: viewer.id,
    headers: request.headers,
  });
  after(() => {
    void flushPearlTracing();
  });
  return Response.json({ allowed: true, chat });
}
