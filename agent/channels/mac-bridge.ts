import { defineChannel, POST } from "eve/channels";
import { resumeHook } from "eve/workflow/api";
import { macBridgeEnabled } from "@/lib/mac-bridge/contract";
import { settledMacWake } from "@/lib/mac-bridge/store";
import { MAC_WAKE_PATH, macHookToken } from "@/lib/mac-bridge/wake";

/** Internal wake-up for mac_wait. The per-operation token is only known to the server. */
export default defineChannel({
  routes: [
    POST(MAC_WAKE_PATH, async (request) => {
      if (!macBridgeEnabled()) return Response.json({ error: "Not found." }, { status: 404 });
      const body = await request.json().catch(() => null) as { id?: unknown; token?: unknown } | null;
      if (typeof body?.id !== "string" || typeof body.token !== "string" ||
          !await settledMacWake(body.id, body.token)) {
        return Response.json({ error: "Not found." }, { status: 404 });
      }
      try {
        await resumeHook(macHookToken(body.id), { settled: true });
      } catch {
        // No waiter is registered.
      }
      return Response.json({ ok: true });
    }),
  ],
});
