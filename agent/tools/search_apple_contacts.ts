import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  getAppleSyncSourceState,
  searchSyncedAppleContacts,
} from "@/lib/apple-sync/store";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { requirePrincipalUser } from "#lib/principal.js";

const tool = defineTool({
  deferred: true,
  description:
    "Search contacts synced from the user's iPhone Apple Contacts (by name, email, phone number, or company).",
  inputSchema: z.object({
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to search Apple Contacts." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "contacts");
    if (!state?.enabled) {
      return {
        ...buildNotConnectedToolResult("apple_contacts"),
        contacts: [],
      };
    }
    const contacts = await searchSyncedAppleContacts(auth.userId, {
      query: input.query,
      limit: input.limit,
    });
    return {
      status: "ok",
      lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
      contacts,
    };
  },
});

export default tool;
