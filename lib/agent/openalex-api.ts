/**
 * OpenAlex public scholarly REST client (https://api.openalex.org).
 * Works without user authentication; supports optional OPENALEX_API_KEY or
 * polite-pool mailto env var for higher rate limits.
 */

export type OpenAlexWorkSummary = {
  readonly id: string;
  readonly title: string;
  readonly publicationYear: number | null;
  readonly citedByCount: number;
  readonly doi: string | null;
  readonly openAccessUrl: string | null;
  readonly authors: readonly string[];
  readonly venue: string | null;
};

export async function searchOpenAlexWorks(args: {
  readonly query: string;
  readonly perPage?: number | null;
  readonly sort?: "relevance_score:desc" | "cited_by_count:desc" | "publication_date:desc" | null;
}): Promise<readonly OpenAlexWorkSummary[]> {
  const params = new URLSearchParams({
    search: args.query,
    "per-page": String(Math.min(25, Math.max(1, args.perPage ?? 10))),
  });
  if (args.sort) params.set("sort", args.sort);
  const apiKey = process.env.OPENALEX_API_KEY?.trim();
  if (apiKey) params.set("api_key", apiKey);
  const mailto = process.env.OPENALEX_MAILTO?.trim() || "hello@pearl.diy";
  params.set("mailto", mailto);

  const res = await fetch(
    `https://api.openalex.org/works?${params.toString()}`,
    {
      headers: { Accept: "application/json" },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`OpenAlex search failed (${res.status}).`);
  }
  const data = (await res.json()) as {
    results?: {
      id?: string;
      display_name?: string;
      publication_year?: number;
      cited_by_count?: number;
      doi?: string | null;
      open_access?: { oa_url?: string | null };
      primary_location?: { source?: { display_name?: string | null } };
      authorships?: { author?: { display_name?: string } }[];
    }[];
  };
  return (data.results ?? []).map((work) => ({
    id: work.id ?? "",
    title: work.display_name ?? "Untitled work",
    publicationYear: work.publication_year ?? null,
    citedByCount: work.cited_by_count ?? 0,
    doi: work.doi ?? null,
    openAccessUrl: work.open_access?.oa_url ?? null,
    authors: (work.authorships ?? [])
      .map((a) => a.author?.display_name ?? "")
      .filter(Boolean)
      .slice(0, 6),
    venue: work.primary_location?.source?.display_name ?? null,
  }));
}
