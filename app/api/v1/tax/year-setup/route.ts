import { z } from "zod";
import { cents, check, taxYear } from "@/lib/finance/tax/document-review";
import { taxDate, taxDay } from "@/lib/finance/tax/year";
import { upsertTaxYearProfile } from "@/lib/finance/tax/year-profile";
import { agiSupported, filingStatus, forEdit, money, positive, readInputs, revision, stateCode, taxRequest } from "./inputs";

const yesNo = z.union([z.boolean(), z.enum(["yes", "no"]).transform((s) => s === "yes")]);
const answer = yesNo.nullable().optional();
const setup = revision.extend({
  filingStatus: filingStatus.optional(),
  residentState: stateCode.optional(),
  residentLocality: z.enum(["NYC", ""]).nullable().optional(),
  partYearResident: yesNo.optional(), hasDependents: yesNo.optional(),
  hasW2: answer, hasSelfEmployment: answer, hasInvestments: answer, hasRental: answer, hasK1: answer,
  deductionMethod: z.enum(["standard", "itemize"]).optional(),
  priorYearAgi: money.nullable().optional(), priorYearStateAgi: money.nullable().optional(),
  priorYearFederalTax: positive.optional(), priorYearStateTax: positive.optional(), priorYearLocalTax: positive.optional(),
  withholdingFederalYtd: positive.optional(), withholdingStateYtd: positive.optional(), withholdingLocalYtd: positive.optional(),
  priorYearCaTax: positive.optional(), withholdingCaYtd: positive.optional(),
});

export function GET(request: Request) {
  return taxRequest(request, () => readInputs(taxYear.parse(new URL(request.url).searchParams.get("year"))));
}

export function PUT(request: Request) {
  return taxRequest(request, async () => {
    // Only the profile endpoint writes identity. A prior return must not change
    // today's demographics, and omitted annual answers must survive partial edits.
    const { priorYearCaTax, withholdingCaYtd, ...input } = setup.parse(await request.json());
    const { profile, withholding } = await forEdit(input, "setup");
    if (priorYearCaTax !== undefined || withholdingCaYtd !== undefined) {
      check((input.residentState ?? profile.residentState) === "CA", "Confirm California residency before entering CA amounts.");
      if (priorYearCaTax !== undefined) input.priorYearStateTax ??= priorYearCaTax;
      if (withholdingCaYtd !== undefined) input.withholdingStateYtd ??= withholdingCaYtd;
    }
    if (profile.residentState && input.residentState && profile.residentState !== input.residentState) {
      check((!profile.withholdingStateYtd || input.withholdingStateYtd !== undefined) &&
        (!profile.priorYearStateTax || input.priorYearStateTax !== undefined) &&
        (profile.priorYearStateAgi == null || input.priorYearStateAgi !== undefined),
      "Review state tax, AGI and withholding before changing states.");
    }
    const next = { ...profile, ...input };
    check(next.residentState && next.filingStatus, "Choose filing status and state for this year.");
    check(!next.residentLocality || next.residentState === "NY", "NYC requires NY residence.");
    check(next.residentLocality || (!next.withholdingLocalYtd && !next.priorYearLocalTax),
      "Review local tax and withholding before removing NYC.");
    check(agiSupported || (input.priorYearAgi === undefined && input.priorYearStateAgi === undefined),
      "Prior AGI storage is unavailable.");
    for (const [code, amount] of Object.entries(withholding)) {
      const total = code === "federal" ? next.withholdingFederalYtd
        : code === next.residentState ? next.withholdingStateYtd
        : code === next.residentLocality ? next.withholdingLocalYtd : null;
      check(total !== null && cents(total) >= cents(amount),
        `Review posted ${code} withholding in Documents first. Include it in the total only once.`);
    }
    await upsertTaxYearProfile(input);
    return { ok: true, year: input.year };
  });
}

const filing = revision.extend({ returnFiledAt: z.iso.date().nullable() }).strict();

export function PATCH(request: Request) {
  return taxRequest(request, async () => {
    const input = filing.parse(await request.json());
    const { profile } = await forEdit(input, "file");
    const { year, returnFiledAt } = input;
    check(!returnFiledAt || (returnFiledAt > `${year}-12-31` && returnFiledAt <= taxDay(new Date(), profile.residentState)),
      `Enter the actual filing date after ${year} and no later than today.`);
    await upsertTaxYearProfile({ year, returnFiledAt: returnFiledAt ? taxDate(returnFiledAt) : null });
    return { ok: true, year };
  });
}
