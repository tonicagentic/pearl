import { NextResponse } from "next/server";
import { chatListResponse } from "@/app/api/chats/response";
import { createSidebarReader } from "@/lib/chat/sidebar-cache";
import { readSidebarRevision } from "@/lib/chat/sidebar-revision";
import { listSidebarChatsForUser } from "@/lib/db/queries";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const maxDuration = 60;

const PRESENCE_POLL_MS = 4_000;
const HEARTBEAT_MS = 15_000;
const PRIVATE_HEADERS = { "cache-control": "private, no-store, no-transform" };
const readSidebar = createSidebarReader({
  readRevision: readSidebarRevision,
  readPage: listSidebarChatsForUser,
});

function writeSseEvent(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Unavailable." }, { status: 503, headers: PRIVATE_HEADERS });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: PRIVATE_HEADERS });
  }

  const encoder = new TextEncoder();

  let shutdown = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let polling = false;
      let lastSentHash = "";
      let lastSentRevision: string | null = null;
      let pollTimer: ReturnType<typeof setTimeout> | null = null;
      let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

      const onAbort = () => {
        if (closed) return;
        close();
        controller.close();
      };
      const close = () => {
        if (closed) return;
        closed = true;
        request.signal.removeEventListener("abort", onAbort);
        if (pollTimer) clearTimeout(pollTimer);
        if (heartbeatTimer) clearTimeout(heartbeatTimer);
        pollTimer = null;
        heartbeatTimer = null;
      };
      shutdown = close;

      const schedulePoll = (delayMs: number) => {
        if (closed) return;
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = setTimeout(() => {
          void poll();
        }, delayMs);
      };

      const scheduleHeartbeat = () => {
        if (closed) return;
        if (heartbeatTimer) clearTimeout(heartbeatTimer);
        heartbeatTimer = setTimeout(() => {
          if (closed) return;
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
          scheduleHeartbeat();
        }, HEARTBEAT_MS);
      };

      const poll = async () => {
        if (closed || polling) return;
        polling = true;
        try {
          const { page, digest, revision } = await readSidebar(viewer.id);
          if (closed) return;
          if (digest !== lastSentHash) {
            lastSentHash = digest;
            controller.enqueue(
              encoder.encode(
                writeSseEvent("chats", {
                  ...chatListResponse(page),
                  emittedAt: new Date().toISOString(),
                }),
              ),
            );
          }
          if (revision !== null && revision !== lastSentRevision) {
            // A wake-up hint, not a cursor or a replay event. Old clients
            // ignore this named event; no account or entity IDs are sent.
            controller.enqueue(encoder.encode(writeSseEvent("desktop-sync", { revision })));
          }
          lastSentRevision = revision;
        } catch {
          // Keep stream open; next poll attempts recovery.
        } finally {
          polling = false;
          schedulePoll(PRESENCE_POLL_MS);
        }
      };

      if (request.signal.aborted) {
        onAbort();
        return;
      }
      request.signal.addEventListener("abort", onAbort, { once: true });
      controller.enqueue(encoder.encode("retry: 2500\n\n"));
      scheduleHeartbeat();
      schedulePoll(0);
    },
    cancel() {
      shutdown();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      ...PRIVATE_HEADERS,
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
