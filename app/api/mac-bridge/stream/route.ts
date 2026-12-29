import { macDevice } from "@/lib/mac-bridge/http";
import { deviceMacOperations } from "@/lib/mac-bridge/store";

export const maxDuration = 60;
const LIFETIME_MS = 50_000;
const ACTIVE_POLL_MS = 400;
const IDLE_POLL_MS = 3_000;

export async function GET(request: Request) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  const { userId, deviceId } = device;
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let last = "";
      let beat = Date.now();
      const started = Date.now();
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        try { controller.close(); } catch { /* already closed */ }
      };
      stop = close;
      request.signal.addEventListener("abort", close, { once: true });
      const poll = async () => {
        if (closed) return;
        if (Date.now() - started > LIFETIME_MS) return close();
        let delay = IDLE_POLL_MS;
        try {
          const state = await deviceMacOperations(userId, deviceId);
          if (closed) return;
          if (state.active) delay = ACTIVE_POLL_MS;
          const payload = JSON.stringify({ queued: state.queued, cancelled: state.cancelled });
          if (payload !== last) {
            last = payload;
            beat = Date.now();
            controller.enqueue(encoder.encode(`event: operations\ndata: ${payload}\n\n`));
          } else if (Date.now() - beat > 15_000) {
            beat = Date.now();
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
          }
        } catch {
          // Keep the feed open through a transient read failure.
        }
        if (!closed) timer = setTimeout(poll, delay);
      };
      controller.enqueue(encoder.encode("retry: 1000\n\n"));
      void poll();
    },
    cancel() { stop(); },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
