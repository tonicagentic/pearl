/**
 * Exa web search for the session-free local chat path.
 * Matches the Exa Search pricing used by eve web_search ($0.007 auto).
 */

import { randomUUID } from "node:crypto";

import {
  blockMessage,
  WEB_SEARCH_FALLBACK_CENTS,
} from "@/lib/billing/config";
import { assertCanSpend, recordUsage } from "@/lib/billing/ledger";
import { exaSearchMicros } from "@/lib/billing/provider-pricing";

const SEARCH_URL = "https://api.exa.ai/search";

type ExaSearchHit = {
  readonly title?: string;
  readonly url?: string;
  readonly publishedDate?: string;
  readonly author?: string;
  readonly text?: string;
};

type ExaSearchResponse = {
  readonly results?: readonly ExaSearchHit[];
  readonly requestId?: string;
};

function exaApiKey(): string | null {
  return process.env.EXA_API_KEY?.trim() || null;
}

export type LocalWebSearchResult =
  | {
      readonly ok: true;
      readonly query: string;
      readonly results: readonly {
        readonly title: string | null;
        readonly url: string | null;
        readonly publishedDate: string | null;
        readonly author: string | null;
        readonly snippet: string | null;
      }[];
    }
  | { readonly ok: false; readonly error: string };

/** Run an Exa Search query and record the published search rate. */
export async function localWebSearch(input: {
  readonly userId: string;
  readonly query: string;
  readonly numResults?: number | null;
}): Promise<LocalWebSearchResult> {
  const apiKey = exaApiKey();
  if (!apiKey) {
    return {
      ok: false,
      error:
        "Web search needs EXA_API_KEY. Escalate to the full agent, or tell the user search is unavailable.",
    };
  }

  const query = input.query.trim();
  if (!query) {
    return { ok: false, error: "query is required." };
  }

  const numResults = Math.min(Math.max(input.numResults ?? 8, 1), 10);

  const gate = await assertCanSpend({
    userId: input.userId,
    cents: WEB_SEARCH_FALLBACK_CENTS,
    reason: "local-web-search",
  });
  if (!gate.ok) {
    return { ok: false, error: blockMessage(gate.reason) };
  }

  try {
    const response = await fetch(SEARCH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        query,
        type: "auto",
        numResults,
        contents: { text: { maxCharacters: 500 } },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return {
        ok: false,
        error: `Exa search failed (${response.status}): ${body.slice(0, 240)}`,
      };
    }

    const data = (await response.json()) as ExaSearchResponse;
    const results = (data.results ?? []).map((hit) => ({
      title: hit.title ?? null,
      url: hit.url ?? null,
      publishedDate: hit.publishedDate ?? null,
      author: hit.author ?? null,
      snippet: hit.text?.slice(0, 400) ?? null,
    }));

    const micros = exaSearchMicros({ type: "auto", numResults });
    try {
      await recordUsage({
        idempotencyKey: `local-web-search:${data.requestId ?? randomUUID()}`,
        userId: input.userId,
        source: "web_search",
        costMicros: micros,
        reservationId: gate.reservationId,
        metadata: {
          provider: "exa_search",
          tool: "web_search",
          path: "local",
          numResults: results.length,
        },
      });
    } catch (error) {
      console.error("[local-web-search] billing", error);
    }

    return { ok: true, query, results };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Web search request failed.",
    };
  }
}
