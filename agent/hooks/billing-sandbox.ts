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
        (async () => {
          const { isDatabaseConfigured } = await import("@/lib/db/client");
          if (!isDatabaseConfigured()) return;
          const { getProjectCodeChatByWriter } = await import("@/lib/db/project-code");
          const linked = await getProjectCodeChatByWriter(ctx.session.id);
          if (!linked) return;
          const { closeProjectCodeWorkspace } = await import("@/lib/coder/project-code-workspace");
          // A replacement eve writer or the Code files panel can reopen the
          // same chat; retain dirty edits when stopping the VM and its meter.
          await closeProjectCodeWorkspace(linked, linked.projectId);
        })(),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          console.error("[billing-sandbox] session.ended", result.reason);
        }
      }
    },
  },
});
