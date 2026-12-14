import { z } from "zod";
import { documentApi, type DocumentContext } from "@/lib/finance/tax/document-api";
import { version } from "@/lib/finance/tax/document-commit";
import { runTaxDocumentExtract } from "@/lib/finance/tax/document-ingest";

export async function POST(request: Request, ctx: DocumentContext) {
  return documentApi(request, async (userId) => {
    const { id } = await ctx.params;
    const { year, revision, replaceDraft } = version.extend({
      extract: z.literal(true), replaceDraft: z.boolean().optional(),
    }).parse(await request.json());
    await runTaxDocumentExtract(userId, id, year, revision, replaceDraft);
    return { ok: true, id };
  });
}
