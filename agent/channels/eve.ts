import { eveChannel, defaultEveAuth } from "eve/channels/eve";
import { localDev, vercelOidc } from "eve/channels/auth";
import { CHAT_ID_MARKER } from "@/lib/agent-mode-context";
import { betterAuthEveAuth, passwordEveAuth } from "@/lib/eve-auth";
import { claimChatHistory, HistoryClaimBusy } from "@/lib/db/history-import";

function chatIdFromClientContext(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>)[CHAT_ID_MARKER];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

export default eveChannel({
  auth: [betterAuthEveAuth, passwordEveAuth, vercelOidc(), localDev()],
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

    try {
      const history = await claimChatHistory({
        chatId: chatIdFromClientContext(ctx.eve.clientContext),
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