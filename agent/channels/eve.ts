import { eveChannel, defaultEveAuth } from "eve/channels/eve";
import { localDev, vercelOidc } from "eve/channels/auth";
import { CHAT_ID_MARKER, FILE_TURN_MARKER } from "@/lib/agent-mode-context";
import { betterAuthEveAuth, passwordEveAuth } from "@/lib/eve-auth";
import { claimChatHistory, HistoryClaimBusy } from "@/lib/db/history-import";

function marker(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>)[key];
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