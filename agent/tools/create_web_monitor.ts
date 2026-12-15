import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import {
  createParallelMonitor,
  isParallelApiConfigured,
} from "@/lib/agent/parallel-api";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

function resolveParallelWebhookUrl(): string | undefined {
  const origin = (
    process.env.BETTER_AUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!origin.startsWith("https://")) return undefined;
  return `${origin}/api/webhooks/parallel`;
}

/**
 * Create a proactive Parallel web monitor for ongoing price, stock, release,
 * or news tracking. Full eve Job tool — always asks approval before creating.
 */
export default defineTool({
  deferred: true,
  description:
    "Create a proactive Parallel Web Monitor that watches the web on a " +
    "schedule (hourly, daily, or weekly) for price drops, product restocks, " +
    "releases, or news events and delivers alerts via Pearl webhook. Requires " +
    "PARALLEL_API_KEY (Vercel Marketplace Parallel integration).",
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Create Parallel Web Monitor?\nWatching: ${input.query}\nCadence: ${input.cadence}`,
  },
  inputSchema: z.object({
    query: z
      .string()
      .min(3)
      .max(1000)
      .describe(
        "What to watch for (for example 'Roundtrip flights SFO to HND under $800 in October 2026').",
      ),
    cadence: z
      .enum(["hourly", "daily", "weekly"])
      .default("daily")
      .describe("How often Parallel checks for material changes."),
    label: z
      .string()
      .max(120)
      .nullish()
      .describe("Optional short label for this monitor."),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_web_monitor");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to create a web monitor." };
    }
    if (!isParallelApiConfigured()) {
      return {
        status: "not_configured",
        error:
          "PARALLEL_API_KEY is not configured on this deploy. Provision Parallel from Vercel Marketplace to enable proactive web monitors.",
      };
    }
    try {
      const monitor = await createParallelMonitor({
        query: input.query.trim(),
        cadence: input.cadence,
        webhookUrl: resolveParallelWebhookUrl(),
        metadata: {
          userId: auth.userId,
          ...(input.label?.trim() ? { label: input.label.trim() } : {}),
        },
      });
      return {
        status: "ok",
        monitorId: monitor.monitor_id ?? monitor.id ?? null,
        query: monitor.query ?? input.query.trim(),
        cadence: monitor.cadence ?? input.cadence,
        monitor,
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not create Parallel web monitor.",
      };
    }
  },
});
