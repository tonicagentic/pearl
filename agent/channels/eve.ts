import { eveChannel, defaultEveAuth } from "eve/channels/eve";
import { ForbiddenError, localDev, vercelOidc, type AuthFn } from "eve/channels/auth";
import { CHAT_ID_MARKER, FILE_TURN_MARKER } from "@/lib/agent-mode-context";
import { betterAuthEveAuth, passwordEveAuth } from "@/lib/eve-auth";
import { claimChatHistory, HistoryClaimBusy } from "@/lib/db/history-import";
import { EVE_BOOTSTRAP_OWNER_HEADER, serverChatArchiveEnabled } from "@/lib/chat/eve-session-bootstrap";
import { findServerChatSession } from "@/lib/db/server-chat-session";

function marker(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>)[key];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

const boundRequests = new WeakMap<Request, { chatId: string; userId: string }>();

const pearlSessionAuth: AuthFn<Request> = async (request) => {
  const path = new URL(request.url).pathname;
  const assertedOwner = request.headers.get(EVE_BOOTSTRAP_OWNER_HEADER);
  if (assertedOwner !== null && request.method === "POST" && path.endsWith("/eve/v1/session")) {
    // The header can only tighten authentication; it never grants an identity.
    // In particular, a mismatched deployment must not silently use localDev.
    const auth = await betterAuthEveAuth(request);
    if (auth?.principalType !== "user" || auth.principalId !== assertedOwner) {
      throw new ForbiddenError({ message: "Invalid session bootstrap principal." });
    }
    return auth;
  }
  const target = /\/eve\/v1\/session\/([^/]+)(?:\/|$)/.exec(path)?.[1];
  if (!target) return null;
  let sessionId: string;
  try { sessionId = decodeURIComponent(target); } catch { return null; }
  const binding = await findServerChatSession(sessionId, serverChatArchiveEnabled());
  if (!binding) return null;
  const auth = await betterAuthEveAuth(request);
  if (auth?.principalType !== "user" || auth.principalId !== binding.userId) {
    throw new ForbiddenError({ message: "This conversation is unavailable." });
  }
  if (!binding.current && request.method !== "GET" && request.method !== "HEAD") {
    throw new ForbiddenError({ message: "This conversation moved to another session." });
  }
  if (binding.serverBound) boundRequests.set(request, binding);
  return auth;
};

export default eveChannel({
  auth: [pearlSessionAuth, betterAuthEveAuth, passwordEveAuth, vercelOidc(), localDev()],
  // Screenshots, images, PDFs, and text files for the thinking-partner flows.
  uploadPolicy: {
    allowedMediaTypes: ["image/*", "text/*", "application/pdf"],
    maxBytes: 10 * 1024 * 1024,
  },
  async onMessage(ctx) {
    const auth = defaultEveAuth(ctx);
    if (!auth || auth.principalType !== "user") {
      return { auth };
    }

    const bound = boundRequests.get(ctx.eve.request);
    if (bound && ctx.eve.sessionId && bound.userId === auth.principalId) {
      const history = await claimChatHistory({
        chatId: bound.chatId, sessionId: ctx.eve.sessionId, userId: bound.userId,
        serverBound: true,
        restoreServerArchive: serverChatArchiveEnabled(),
      });
      const context = ctx.eve.clientContext;
      const chatContext = { [CHAT_ID_MARKER]: bound.chatId };
      return {
        auth,
        history,
        clientContext: context && typeof context === "object" && !Array.isArray(context)
          ? { ...context, ...chatContext }
          : [...(typeof context === "string" ? [context] : context ?? []), JSON.stringify(chatContext)],
      };
    }

    const fileTurn = marker(ctx.eve.clientContext, FILE_TURN_MARKER);
    if (fileTurn) {
      if (!ctx.eve.sessionId) throw new Error("Open the file conversation before sending.");
      const { fileTurnHistory } = await import("@/lib/db/file-chat");
      const history = await fileTurnHistory(auth.principalId, ctx.eve.sessionId, fileTurn);
      return { auth, history };
    }

    try {
      const history = await claimChatHistory({
        chatId: marker(ctx.eve.clientContext, CHAT_ID_MARKER),
        sessionId: ctx.eve.sessionId,
        userId: auth.principalId,
      });
      return history.length ? { auth, history } : { auth };
    } catch (error) {
      // Do not run a competing turn without the context being imported.
      if (error instanceof HistoryClaimBusy) throw error;
      // Preserve availability for local chats and transient database outages.
      // A failed lookup never acknowledges or deletes the original transcript.
      console.error("[eve.channel] history import failed; continuing send", {
        sessionId: ctx.eve.sessionId,
        error: error instanceof Error ? error.name : "unknown",
      });
      return { auth };
    }
  },
});