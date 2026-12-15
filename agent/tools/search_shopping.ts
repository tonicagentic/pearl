import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchParallelShopping } from "@/lib/agent/parallel-api";
import { maxResults, runParallelSearch } from "../lib/parallel-search.ts";

export default defineTool({
  deferred: true,
  description: "Compare live shopping results, products, retailer prices, availability and ratings. Does not buy.",
  inputSchema: z.object({
    query: z.string().trim().min(1).max(300),
    minPrice: z.number().nonnegative().nullish(),
    maxPrice: z.number().positive().nullish(),
    category: z.string().max(120).nullish(),
    currency: z.string().max(8).nullish(),
    maxResults,
  }),
  execute(input, ctx) {
    if (input.minPrice != null && input.maxPrice != null && input.minPrice > input.maxPrice) {
      return { status: "error", error: "Minimum price exceeds maximum price." };
    }
    return runParallelSearch(ctx, "items", input.maxResults, () =>
      searchParallelShopping({
        query: input.query,
        minPrice: input.minPrice ?? undefined,
        maxPrice: input.maxPrice ?? undefined,
        category: input.category ?? undefined,
        currency: input.currency ?? undefined,
        maxResults: input.maxResults ?? undefined,
      }, ctx.abortSignal),
    );
  },
});
