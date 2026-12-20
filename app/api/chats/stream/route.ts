import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { chatListResponse } from "@/app/api/chats/response";
import { listChatsPageByUser } from "@/lib/db/queries";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const maxDuration = 60;

const PRESENCE_POLL_MS = 4_000;
const HEARTBEAT_MS = 15_000;

function writeSseEvent(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function payloadHash(payload: unknown): string {
  return createHash("sha1").update(JSON.stringify(payload)).digest("hex");
}

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Unavailable." }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const encoder = new TextEncoder();

  let shutdown = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let polling = false;
      let lastSentHash = "";
      let pollTimer: ReturnType<typeof setTimeout> | null = null;
      let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

      const close = () => {
        if (closed) return;
        closed = true;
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
          const payload = chatListResponse(
            await listChatsPageByUser(viewer.id),
          );
          const digest = payloadHash(payload);
          if (digest !== lastSentHash) {
            lastSentHash = digest;
            controller.enqueue(
              encoder.encode(
                writeSseEvent("chats", {
                  ...payload,
                  emittedAt: new Date().toISOString(),
                }),
              ),
            );
          }
        } catch {
          // Keep stream open; next poll attempts recovery.
        } finally {
          polling = false;
          schedulePoll(PRESENCE_POLL_MS);
        }
      };

      controller.enqueue(encoder.encode("retry: 2500\n\n"));
      scheduleHeartbeat();
      schedulePoll(0);

      request.signal.addEventListener(
        "abort",
        () => {
          if (!closed) controller.close();
          close();
        },
        { once: true },
      );
    },
    cancel() {
      shutdown();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
