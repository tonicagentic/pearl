import { z } from "zod";
import { check } from "@/lib/finance/tax/document-review";
import { upsertTaxYearProfile } from "@/lib/finance/tax/year-profile";
import { forEdit, isBusiness, revision, taxRequest } from "../../year-setup/inputs";

export function POST(request: Request) {
  return taxRequest(request, async () => {
    const input = revision.extend({ reviewed: z.boolean().default(true) }).parse(await request.json());
    const { activities, entities } = await forEdit(input);
    const businesses = activities.filter(isBusiness);
    check(!input.reviewed || (businesses.length && businesses.every((a) =>
      entities.some((e) => a.entityId === e.id))), "Review each Schedule C business and its filing entity first.");
    await upsertTaxYearProfile({ year: input.year, businessExpensesReviewedAt: input.reviewed ? new Date() : null });
    return { ok: true, year: input.year };
  });
}
