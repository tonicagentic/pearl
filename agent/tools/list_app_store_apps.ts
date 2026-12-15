import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listAppStoreApps } from "@/lib/agent/apple-developer-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List apps in the user's connected Apple Developer / App Store Connect account.",
  inputSchema: z.object({
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "apple-developer",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const apps = await listAppStoreApps(
        {
          issuerId: auth.fields.issuerId!,
          keyId: auth.fields.keyId!,
          privateKeyPem: auth.fields.privateKeyPem!,
        },
        input.limit,
      );
      return { status: "ok", apps };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list App Store Connect apps.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential(
    "apple-developer",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
