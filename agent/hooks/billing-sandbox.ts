import { defineHook } from "eve/hooks";

import { noteSandboxStopped } from "@/lib/billing/sandbox-meter";

/**
 * Close coder sandbox meters when the parent session ends. The root agent
 * uses just-bash and does not open a Vercel Sandbox, so do not call
 * getSandbox() here — that would start one only to stop it.
 */
export default defineHook({
  events: {
    async "session.ended"(_event, ctx) {
      try {
        await noteSandboxStopped({ sandboxId: `writing:${ctx.session.id}` });
        await noteSandboxStopped({ sandboxId: `coder:${ctx.session.id}` });
      } catch (error) {
        console.error("[billing-sandbox] session.ended", error);
      }
    },
  },
});
