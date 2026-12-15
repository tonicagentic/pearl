import { defineHook } from "eve/hooks";

import { noteSandboxStopped } from "@/lib/billing/sandbox-meter";

/**
 * Close legacy meters and any named Code workspaces independently. Never
 * open the root just-bash sandbox, or start a VM just to stop it.
 */
export default defineHook({
  events: {
    async "session.ended"(_event, ctx) {
      const results = await Promise.allSettled([
        noteSandboxStopped({ sandboxId: `writing:${ctx.session.id}` }),
        noteSandboxStopped({ sandboxId: `coder:${ctx.session.id}` }),
        import("@/lib/coder/workspace").then(({ closeCodeWorkspaces }) =>
          closeCodeWorkspaces(ctx.session.id),
        ),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          console.error("[billing-sandbox] session.ended", result.reason);
        }
      }
    },
  },
});
