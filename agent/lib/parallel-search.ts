import type { ToolContext } from "eve/tools";
import { z } from "zod";

import { isParallelApiConfigured } from "@/lib/agent/parallel-api";
import {
  PARALLEL_VERTICAL_SEARCH_MICROS,
  usdToMicros,
} from "@/lib/billing/provider-pricing";
import { reserveToolSpend } from "./tool-spend.ts";

export const maxResults = z.number().int().min(1).max(15).nullish();

const fallback = {
  status: "fallback_to_web_search",
  error: "Structured search is unavailable. Call web_search instead; do not guess live details.",
} as const;

type SearchResult = Readonly<Record<string, unknown>>;

/** One paid lookup, not one charge per item. General web_search is metered separately by eve's hook. */
export async function runParallelSearch(
  ctx: ToolContext,
  field: "items" | "places" | "flights" | "hotels",
  limit: number | null | undefined,
  search: () => Promise<SearchResult>,
) {
  if (!isParallelApiConfigured()) return fallback;
  ctx.abortSignal.throwIfAborted();
  const spend = await reserveToolSpend(ctx, PARALLEL_VERTICAL_SEARCH_MICROS);
  if (!spend.ok) return { status: "blocked", error: spend.error };

  try {
    let data: SearchResult;
    try {
      ctx.abortSignal.throwIfAborted();
      data = await search();
    } catch {
      ctx.abortSignal.throwIfAborted();
      return fallback;
    }
    const rows = data?.results ?? data?.[field];
    if (!Array.isArray(rows) || data.error) return fallback;

    const reported = data.costUsd ?? data.cost_usd;
    const hasCost = typeof reported === "number" && Number.isFinite(reported) && reported >= 0;
    const micros = hasCost ? usdToMicros(reported) : PARALLEL_VERTICAL_SEARCH_MICROS;
    await spend.record("web_search", micros, {
      provider: "parallel",
      pricing: hasCost ? "provider" : "parallel_vertical_list",
      numResults: rows.length,
    });

    // Return complete records only: a clipped fare, address or booking URL is misleading.
    const results: SearchResult[] = [];
    let remaining = 16_000;
    for (const row of rows.slice(0, limit ?? 8)) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const length = JSON.stringify(row).length;
      if (length > remaining) continue;
      results.push(row);
      remaining -= length;
    }
    if (rows.length && !results.length) return fallback;
    return { status: "ok", results, truncated: results.length < rows.length };
  } finally {
    // Also covers cancellation, invalid results and ledger failures.
    await spend.release();
  }
}
