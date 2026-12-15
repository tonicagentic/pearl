import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List recent DocuSign envelopes and signature status for the signed-in user (read-only).",
  inputSchema: z.object({
    fromDate: z
      .string()
      .nullish()
      .describe("ISO date string (defaults to 30 days ago)."),
    status: z
      .string()
      .nullish()
      .describe("Optional comma-separated statuses (e.g. sent,completed)."),
    count: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "docusign",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const host =
        process.env.DOCUSIGN_ACCOUNT_HOST?.trim() || "account.docusign.com";
      const userInfoRes = await fetch(`https://${host}/oauth/userinfo`, {
        headers: { Authorization: `Bearer ${auth.token}` },
        cache: "no-store",
      });
      if (!userInfoRes.ok) {
        throw new Error(`DocuSign userinfo failed (${userInfoRes.status}).`);
      }
      const userInfo = (await userInfoRes.json()) as {
        accounts?: {
          account_id?: string;
          base_uri?: string;
          is_default?: boolean;
        }[];
      };
      const account =
        userInfo.accounts?.find((a) => a.is_default) ?? userInfo.accounts?.[0];
      if (!account?.account_id || !account.base_uri) {
        throw new Error("No DocuSign account found for this grant.");
      }

      const fromDate =
        input.fromDate?.trim() ||
        new Date(Date.now() - 30 * 86_400_000).toISOString();
      const params = new URLSearchParams({
        from_date: fromDate,
        count: String(Math.min(50, Math.max(1, input.count ?? 20))),
      });
      if (input.status?.trim()) params.set("status", input.status.trim());

      const envRes = await fetch(
        `${account.base_uri}/restapi/v2.1/accounts/${encodeURIComponent(account.account_id)}/envelopes?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${auth.token}` },
          cache: "no-store",
        },
      );
      if (!envRes.ok) {
        throw new Error(`DocuSign envelopes failed (${envRes.status}).`);
      }
      const data = (await envRes.json()) as {
        envelopes?: {
          envelopeId?: string;
          emailSubject?: string;
          status?: string;
          sentDateTime?: string;
          completedDateTime?: string;
        }[];
      };
      return {
        status: "ok",
        envelopes: (data.envelopes ?? []).map((e) => ({
          envelopeId: e.envelopeId ?? "",
          subject: e.emailSubject ?? "(No subject)",
          status: e.status ?? "unknown",
          sentAt: e.sentDateTime ?? null,
          completedAt: e.completedDateTime ?? null,
        })),
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list DocuSign envelopes.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.DOCUSIGN_CONNECTOR?.trim()) return null;
  return gatedToolExport("docusign", tool)(ctx);
});
