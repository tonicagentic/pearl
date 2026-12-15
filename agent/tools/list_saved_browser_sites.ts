import { defineTool } from "eve/tools";
import { z } from "zod";

import { listSavedSiteSessions } from "@/lib/browser/site-sessions";
import { requirePrincipalUser } from "#lib/principal.js";

/**
 * Read-only summary of saved site login domains.
 * Never returns cookies, tokens, or storageState.
 */
export default defineTool({
  deferred: true,
  description:
    "List domains where the user has saved encrypted browser login sessions " +
    "for Handoff. Returns only domain labels — never cookies or passwords.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }
    const sites = await listSavedSiteSessions(auth.userId);
    return {
      success: true as const,
      domains: sites.map((s) => s.domain),
      sites: sites.map((s) => ({
        domain: s.domain,
        label: s.label,
        lastUsedAt: s.lastUsedAt,
      })),
    };
  },
});
