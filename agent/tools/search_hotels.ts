import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchParallelHotels } from "@/lib/agent/parallel-api";
import { maxResults, runParallelSearch } from "../lib/parallel-search.ts";

export default defineTool({
  deferred: true,
  description: "Search live hotels and lodging availability, nightly rates, ratings and amenities. Does not book.",
  inputSchema: z.object({
    destination: z.string().trim().min(1).max(160),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    guests: z.number().int().min(1).max(10).nullish(),
    maxPricePerNight: z.number().positive().nullish(),
    amenities: z.array(z.string().max(60)).max(10).nullish(),
    maxResults,
  }),
  execute(input, ctx) {
    if (input.checkOut <= input.checkIn) {
      return { status: "error", error: "Check-out must be after check-in." };
    }
    return runParallelSearch(ctx, "hotels", input.maxResults, () =>
      searchParallelHotels({
        destination: input.destination,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        guests: input.guests ?? undefined,
        maxPricePerNight: input.maxPricePerNight ?? undefined,
        amenities: input.amenities ?? undefined,
        maxResults: input.maxResults ?? undefined,
      }, ctx.abortSignal),
    );
  },
});
