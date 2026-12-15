import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchOpenAlexWorks } from "@/lib/agent/openalex-api";

export default defineTool({
  deferred: true,
  description:
    "Search OpenAlex for scholarly papers, preprints, citations, authors, and open-access PDFs. Works with no sign-in required.",
  inputSchema: z.object({
    query: z.string().min(1).describe("Topic, title, or keywords to search."),
    perPage: z.number().int().min(1).max(25).nullish(),
    sort: z
      .enum([
        "relevance_score:desc",
        "cited_by_count:desc",
        "publication_date:desc",
      ])
      .nullish(),
  }),
  async execute(input) {
    try {
      const works = await searchOpenAlexWorks({
        query: input.query,
        perPage: input.perPage,
        sort: input.sort,
      });
      return { status: "ok", works };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not search OpenAlex.",
      };
    }
  },
});
