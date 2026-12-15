import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchParallelFlights } from "@/lib/agent/parallel-api";
import { maxResults, runParallelSearch } from "../lib/parallel-search.ts";

const airport = z.string().trim().regex(/^[A-Za-z]{3}$/).describe("IATA airport or city code.");

export default defineTool({
  deferred: true,
  description: "Find live one-way or round-trip flights, schedules, stops and fares. Does not book.",
  inputSchema: z.object({
    origin: airport,
    destination: airport,
    departDate: z.iso.date(),
    returnDate: z.iso.date().nullish(),
    passengers: z.number().int().min(1).max(9).nullish(),
    cabinClass: z.enum(["economy", "premium_economy", "business", "first"]).nullish(),
    maxStops: z.number().int().min(0).max(3).nullish(),
    maxResults,
  }),
  execute(input, ctx) {
    if (input.returnDate && input.returnDate < input.departDate) {
      return { status: "error", error: "Return date cannot precede departure." };
    }
    return runParallelSearch(ctx, "flights", input.maxResults, () =>
      searchParallelFlights({
        origin: input.origin,
        destination: input.destination,
        departDate: input.departDate,
        returnDate: input.returnDate ?? undefined,
        passengers: input.passengers ?? undefined,
        cabinClass: input.cabinClass ?? undefined,
        maxStops: input.maxStops ?? undefined,
        maxResults: input.maxResults ?? undefined,
      }, ctx.abortSignal),
    );
  },
});
