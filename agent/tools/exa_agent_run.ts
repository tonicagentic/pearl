import { defineDynamic, defineTool } from "eve/tools";
import { analysisSurfaceEnabled } from "#lib/lane-state.js";
import { surfaceTool } from "#lib/tool-exposure.js";
import { z } from "zod";

import { isBillingActive } from "@/lib/billing/accounts";
import { DEFAULT_EXA_RESERVATION_CENTS } from "@/lib/billing/config";
import { recordUsage } from "@/lib/billing/ledger";
import { principalIdFromAuth } from "@/lib/billing/principal";
import { reserveToolSpend } from "../lib/tool-spend.ts";
import {
  exaAgentEffortMicros,
  exaAgentEffortUsd,
  MICROS_PER_CENT,
  parseExaCostDollars,
  usdToMicros,
} from "@/lib/billing/provider-pricing";

// Deep research and lead-list generation via the Exa Agent API
// (https://api.exa.ai/agent/runs). Exa runs the multi-step search,
// verification, and enrichment internally; this tool starts a run and polls
// it until a terminal status, returning the structured result.
//
// Requires EXA_API_KEY in the environment.
//
// Note: keep inputSchema a plain ZodObject - eve introspects `.shape` when
// building the model-facing tool parameters, so avoid z.preprocess/.refine
// wrappers. Models also commonly send explicit nulls for optional fields,
// hence .nullish() plus null-coercion inside execute.

const AGENT_RUNS_URL = "https://api.exa.ai/agent/runs";
const POLL_INTERVAL_MS = 5_000;
const MAX_WAIT_MS = 240_000;
const EXA_TEXT_MAX_CHARS = 12_000;
const EXA_STRUCTURED_MAX_CHARS = 40_000;
const EXA_GROUNDING_MAX_CHARS = 20_000;

// Default structured-output schema covering both primary use cases (lead
// lists via `companies`, deep dives via overview/funding/competitors/people).
// Everything is optional so Exa fills what the task actually produces; the
// model under test cannot be relied on to emit nested output schemas itself.
const DEFAULT_RESEARCH_SCHEMA = (maxItems: number) => ({
  type: "object",
  properties: {
    overview: {
      type: "string",
      description: "2-3 sentence overview of the researched subject",
    },
    companies: {
      type: "array",
      maxItems,
      items: {
        type: "object",
        properties: {
          company_name: { type: "string" },
          website: { type: "string", format: "uri" },
          product_description: {
            type: "string",
            description: "in 12 words or less",
          },
          icp_fit_score: {
            type: "integer",
            description: "1-10, when scoring against an ICP",
          },
          icp_fit_reasoning: {
            type: "string",
            description: "one-liner in 20 words or less",
          },
        },
        required: ["company_name", "website"],
      },
    },
    funding: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        properties: {
          round: { type: "string" },
          amount: { type: "string" },
          date: { type: "string" },
        },
      },
    },
    competitors: {
      type: "array",
      maxItems: 10,
      items: { type: "string" },
    },
    key_people: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          title: { type: "string" },
        },
      },
    },
  },
});

const inputSchema = z.object({
  query: z
    .string()
    .describe(
      "Natural-language research task: the company to research, or the lead list to build (ICP, geography, stage, count). Always include this, even when polling an in-progress run with runId.",
    ),
  runId: z
    .string()
    .describe(
      "Run id from a previous call. Pass this (instead of query) to check progress or fetch the finished result.",
    )
    .nullish(),
  outputSchema: z
    .record(z.string(), z.unknown())
    .describe(
      "JSON schema for the structured result. Bound arrays with maxItems. For lead lists always include company_name, website, product_description, icp_fit_score, icp_fit_reasoning.",
    )
    .nullish(),
  systemPrompt: z
    .string()
    .describe(
      "Optional scoring rules, source preferences, dedup and exclusion emphasis.",
    )
    .nullish(),
  exclusions: z
    .array(z.record(z.string(), z.unknown()))
    .describe(
      "Companies to avoid: competitors, existing customers, or results from earlier runs.",
    )
    .nullish(),
  listItemFields: z
    .array(
      z.object({
        name: z.string(),
        type: z
          .enum(["string", "number", "integer", "boolean"])
          .nullish()
          .describe("Defaults to string."),
        description: z.string().nullish(),
      }),
    )
    .describe(
      "Recommended for list building: flat per-item fields (name, type, description). The tool builds the JSON schema internally, which is more reliable than hand-writing outputSchema.",
    )
    .nullish(),
  maxItems: z
    .number()
    .int()
    .positive()
    .describe("Maximum number of items in the built list. Defaults to 10.")
    .nullish(),
  effort: z
    .enum(["minimal", "low", "medium", "auto", "high", "xhigh", "max"])
    .describe(
      "Research depth. low by default; medium/auto for standard research; high/xhigh/max for large or hard lists.",
    )
    .nullish(),
});

type AgentRunResult = {
  status: string;
  runId?: string;
  output?: {
    text?: string;
    structured?: unknown;
    grounding?: unknown;
  };
  /** Parsed Exa `costDollars.total` (object on the wire). */
  costDollars?: number;
  costBreakdown?: {
    readonly agentCompute?: number;
    readonly search?: number;
    readonly emails?: number;
    readonly phoneNumbers?: number;
    readonly dataSources?: Record<string, number>;
  };
  effort?: string;
  note?: string;
  error?: string;
  truncated?: {
    readonly text?: boolean;
    readonly structured?: boolean;
    readonly grounding?: boolean;
  };
};

function truncateString(
  value: string | undefined,
  maxChars: number,
): { value: string | undefined; truncated: boolean } {
  if (typeof value !== "string") return { value: undefined, truncated: false };
  if (value.length <= maxChars) return { value, truncated: false };
  return { value: value.slice(0, maxChars), truncated: true };
}

function truncateUnknown(
  value: unknown,
  maxChars: number,
): { value: unknown; truncated: boolean } {
  if (value == null) return { value, truncated: false };
  if (typeof value === "string") {
    const clipped = truncateString(value, maxChars);
    return { value: clipped.value, truncated: clipped.truncated };
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return {
      value: { _truncated: true, reason: "non-serializable output" },
      truncated: true,
    };
  }
  if (serialized.length <= maxChars) {
    return { value, truncated: false };
  }
  return {
    value: {
      _truncated: true,
      preview: serialized.slice(0, maxChars),
      originalBytes: serialized.length,
    },
    truncated: true,
  };
}

async function startAgentRun(
  body: Record<string, unknown>,
  apiKey: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(AGENT_RUNS_URL, {
    body: JSON.stringify(body),
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Exa Agent API error (${response.status}): ${detail.slice(0, 300)}`,
    );
  }

  return (await response.json()) as Record<string, unknown>;
}

async function getAgentRun(
  runId: string,
  apiKey: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(
    `${AGENT_RUNS_URL}/${encodeURIComponent(runId)}`,
    {
      headers: { authorization: `Bearer ${apiKey}` },
      method: "GET",
    },
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Exa Agent API error (${response.status}): ${detail.slice(0, 300)}`,
    );
  }

  return (await response.json()) as Record<string, unknown>;
}

function toAgentRunResult(
  result: Record<string, unknown>,
  effortHint?: string | null,
): AgentRunResult {
  const output = result.output as
    | { text?: string; structured?: unknown; grounding?: unknown }
    | undefined;
  const parsedCost = parseExaCostDollars(result.costDollars);
  const request = result.request as { effort?: unknown } | undefined;
  const effort =
    (typeof result.effort === "string" ? result.effort : undefined) ||
    (typeof request?.effort === "string" ? request.effort : undefined) ||
    effortHint || undefined;
  const text = truncateString(output?.text, EXA_TEXT_MAX_CHARS);
  const structured = truncateUnknown(
    output?.structured,
    EXA_STRUCTURED_MAX_CHARS,
  );
  const grounding = truncateUnknown(output?.grounding, EXA_GROUNDING_MAX_CHARS);

  return {
    status: typeof result.status === "string" ? result.status : "unknown",
    runId: typeof result.id === "string" ? result.id : undefined,
    output: output
      ? {
          structured: structured.value,
          text: text.value,
          grounding: grounding.value,
        }
      : undefined,
    costDollars: parsedCost?.total,
    costBreakdown: parsedCost
      ? {
          agentCompute: parsedCost.agentCompute,
          search: parsedCost.search,
          emails: parsedCost.emails,
          phoneNumbers: parsedCost.phoneNumbers,
          dataSources: parsedCost.dataSources,
        }
      : undefined,
    effort,
    error:
      result.error !== undefined && typeof result.error !== "object"
        ? String(result.error)
        : undefined,
    truncated:
      text.truncated || structured.truncated || grounding.truncated
        ? {
            text: text.truncated || undefined,
            structured: structured.truncated || undefined,
            grounding: grounding.truncated || undefined,
          }
        : undefined,
  };
}

async function recordExaCost(
  summary: AgentRunResult,
  userId: string | null,
): Promise<void> {
  if (!userId || !summary.runId || !(await isBillingActive())) {
    return;
  }
  // Prefer Exa's reported total; fall back to fixed-effort list price when
  // the run omits costDollars (e.g. some cancelled/error paths).
  const reportedUsd = summary.costDollars;
  const reported =
    typeof reportedUsd === "number" && reportedUsd >= 0
      ? { micros: usdToMicros(reportedUsd), usd: reportedUsd, pricing: "exa_reported" as const }
      : null;
  const fallbackMicros = exaAgentEffortMicros(summary.effort);
  const micros =
    reported?.micros ??
    (fallbackMicros != null && fallbackMicros > 0 ? fallbackMicros : 0);
  if (micros <= 0) {
    return;
  }
  const usd = reported?.usd ?? exaAgentEffortUsd(summary.effort) ?? 0;
  try {
    await recordUsage({
      idempotencyKey: `exa_agent:${summary.runId}`,
      userId,
      source: "exa_agent",
      costMicros: micros,
      metadata: {
        runId: summary.runId,
        status: summary.status,
        provider: "exa_agent",
        effort: summary.effort ?? null,
        pricing: reported?.pricing ?? "effort_list",
        costUsd: usd,
        costMicros: micros,
        breakdown: summary.costBreakdown ?? null,
      },
    });
  } catch (error) {
    console.error("[exa_agent_run] billing", error);
  }
}

const tool = defineTool({
  description:
    "Deep company research and lead-list generation backed by the Exa Agent API. Exa decomposes the query, searches, verifies, enriches, and returns structured output with citations. Use for company deep dives, competitor analysis, ICP-based lead lists, and market research. For quick single lookups prefer web_search instead.",
  inputSchema,
  label: {
    start(input) {
      const query = typeof input.query === "string" ? input.query.trim() : "";
      if (query) {
        const short = query.length > 48 ? `${query.slice(0, 47)}…` : query;
        return `Researching ${short}`;
      }
      return "Researching with Exa";
    },
    complete(_input, output) {
      if (
        output &&
        typeof output === "object" &&
        "status" in output &&
        (output as { status?: string }).status === "error"
      ) {
        return "Research failed";
      }
      return "Finished Exa research";
    },
  },
  async execute(input, ctx) {
    // Coerce nulls to undefined, then guard.
    const query = input.query ?? undefined;
    const runId = input.runId ?? undefined;

    if (!query) {
      return {
        status: "error",
        error:
          "query is required. Describe the research task or lead list to build.",
      } satisfies AgentRunResult;
    }

    const apiKey = process.env.EXA_API_KEY?.trim();

    if (!apiKey) {
      return {
        status: "error",
        error:
          "EXA_API_KEY is not configured. Add it to the environment (https://dashboard.exa.ai/api-keys) and retry.",
      } satisfies AgentRunResult;
    }

    const userId = principalIdFromAuth(ctx.session.auth);
    const startedAt = Date.now();
    const effort = input.effort ?? "low";

    // Polls from later calls share the provider's stable run ID.
    async function poll(id: string, key: string, initial?: Record<string, unknown>) {
      let result = initial ?? await getAgentRun(id, key);
      for (;;) {
        const summary = toAgentRunResult({ ...result, id }, effort);
        const status = summary.status;

        if (
          status === "completed" ||
          status === "failed" ||
          status === "cancelled"
        ) {
          await recordExaCost(summary, userId);
          return summary;
        }

        if (Date.now() - startedAt >= MAX_WAIT_MS) {
          return {
            ...summary,
            status: status || "running",
            note: "The run is still in progress. Call this tool again with the same runId to fetch the result.",
          };
        }

        if (result !== initial) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        }
        result = await getAgentRun(id, key);
      }
    }
    if (runId) return poll(runId, apiKey);

    // Starting a new run. Non-streaming runs hold their result for ~10
    // minutes of polling, so start, then poll by id.
    //
    // GLM-class models frequently drop optional/nested tool params, so
    // structured output is the DEFAULT: a combined research schema covering
    // both lead lists (companies) and deep dives (overview, funding,
    // competitors, people). Explicit outputSchema/listItemFields win when
    // provided.
    let outputSchema = input.outputSchema;

    if (!outputSchema && input.listItemFields?.length) {
      const maxItems = input.maxItems ?? 10;
      const properties = Object.fromEntries(
        input.listItemFields.map((field) => [
          field.name,
          {
            type: field.type ?? "string",
            ...(field.description ? { description: field.description } : {}),
          },
        ]),
      );

      outputSchema = {
        type: "object",
        properties: {
          items: {
            type: "array",
            maxItems,
            items: {
              type: "object",
              properties,
              required: input.listItemFields.map((field) => field.name),
            },
          },
        },
        required: ["items"],
      };
    } else if (!outputSchema) {
      outputSchema = DEFAULT_RESEARCH_SCHEMA(input.maxItems ?? 10);
    }

    const spend = await reserveToolSpend(
      ctx,
      exaAgentEffortMicros(effort) ?? DEFAULT_EXA_RESERVATION_CENTS * MICROS_PER_CENT,
    );
    if (!spend.ok) return { status: "error", error: spend.error };
    try {
      const result = await startAgentRun(
        {
          query,
          effort,
          ...(outputSchema ? { outputSchema } : {}),
          ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
          ...(input.exclusions?.length ? { input: { exclusion: input.exclusions } } : {}),
        },
        apiKey,
      );
      const id = result.id;
      if (typeof id !== "string" || !id) {
        return { status: "error", error: "The Exa Agent API did not return a run id." };
      }
      return await poll(id, apiKey, result);
    } finally {
      await spend.release();
    }
  },
});

const expose = surfaceTool(tool, analysisSurfaceEnabled);
export default defineDynamic(() => expose());

