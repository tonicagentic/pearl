import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchParallelPlaces } from "@/lib/agent/parallel-api";
import { maxResults, runParallelSearch } from "../lib/parallel-search.ts";

export default defineTool({
  deferred: true,
  description: "Find nearby places, restaurants, cafés, shops and venues with live hours, ratings and addresses.",
  inputSchema: z.object({
    query: z.string().trim().min(1).max(300),
    location: z.string().max(160).nullish().describe("City, neighborhood or area."),
    openNow: z.boolean().nullish(),
    priceLevel: z.string().max(20).nullish(),
    maxResults,
  }),
  execute(input, ctx) {
    return runParallelSearch(ctx, "places", input.maxResults, () =>
      searchParallelPlaces({
        query: input.query,
        location: input.location ?? undefined,
        openNow: input.openNow ?? undefined,
        priceLevel: input.priceLevel ?? undefined,
        maxResults: input.maxResults ?? undefined,
      }, ctx.abortSignal),
    );
  },
});
