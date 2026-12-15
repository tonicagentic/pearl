import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listTestFlightBuilds } from "@/lib/agent/apple-developer-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List recent TestFlight / App Store Connect builds and their processing status.",
  inputSchema: z.object({
    appId: z
      .string()
      .optional()
      .describe("Optional App Store Connect app ID to filter builds."),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "apple-developer",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const builds = await listTestFlightBuilds(
        {
          issuerId: auth.fields.issuerId!,
          keyId: auth.fields.keyId!,
          privateKeyPem: auth.fields.privateKeyPem!,
        },
        { appId: input.appId, limit: input.limit },
      );
      return { status: "ok", builds };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list TestFlight builds.",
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
