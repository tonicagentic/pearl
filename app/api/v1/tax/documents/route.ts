import { z } from "zod";
import { withUserDb } from "@/lib/finance/db";
import { documentApi } from "@/lib/finance/tax/document-api";
import { createTaxDocumentFromUpload, intake, runTaxDocumentExtract } from "@/lib/finance/tax/document-ingest";
import { check, taxYear } from "@/lib/finance/tax/document-review";
import { filingReview } from "@/lib/finance/tax/document-service";

export async function GET(request: Request) {
  return documentApi(request, (userId) => {
    const year = taxYear.parse(new URL(request.url).searchParams.get("year"));
    return withUserDb(userId, () => filingReview(year));
  });
}

export async function POST(request: Request) {
  return documentApi(request, async (userId) => {
    if (request.headers.get("content-type")?.includes("application/json")) {
      const manual = intake.extend({ requestId: z.uuid() }).parse(await request.json());
      return withUserDb(userId, () => createTaxDocumentFromUpload(manual));
    }
    check(Number(request.headers.get("content-length")) < 4_100_000, "Choose a file up to 4 MB.");
    const form = await request.formData();
    const file = form.get("file");
    check(file instanceof File && form.get("extract") === "true", "Select a PDF or CSV and confirm AI extraction.");
    const fields = intake.parse(Object.fromEntries(form));
    const result = await withUserDb(userId, () => createTaxDocumentFromUpload({ ...fields, file }));
    if (!result.duplicate) await runTaxDocumentExtract(userId, result.id, fields.year, 0);
    return { ok: true, ...result };
  });
}
