import { defineDynamic, defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { recordEstimate } from "@/lib/finance/tax/payment-ledger";
import { upsertTaxYearProfile } from "@/lib/finance/tax/year-profile";
import { withFinanceUserWrite } from "../lib/finance-tool-helpers.ts";

const taxYear = z.number().int().min(2018).max(new Date().getUTCFullYear() + 1);

const tools = {
  upsert_tax_year_profile: defineTool({
    deferred: true,
    approval: once(),
    description:
      "Update tax-year profile inputs (filing status, residency, withholding, and prior-year tax values). Always asks for approval.",
    inputSchema: z.object({
      year: taxYear,
      filingStatus: z.string().nullish(),
      residentState: z.string().max(32).nullish(),
      residentLocality: z.string().max(80).nullish(),
      partYearResident: z.boolean().nullish(),
      hasW2: z.boolean().nullish(),
      hasSelfEmployment: z.boolean().nullish(),
      hasInvestments: z.boolean().nullish(),
      hasRental: z.boolean().nullish(),
      hasK1: z.boolean().nullish(),
      hasDependents: z.boolean().nullish(),
      deductionMethod: z.string().max(32).nullish(),
      priorYearAgi: z.number().finite().nullish(),
      priorYearStateAgi: z.number().finite().nullish(),
      priorYearFederalTax: z.number().finite().nullish(),
      priorYearStateTax: z.number().finite().nullish(),
      priorYearLocalTax: z.number().finite().nullish(),
      withholdingFederalYtd: z.number().finite().nullish(),
      withholdingStateYtd: z.number().finite().nullish(),
      withholdingLocalYtd: z.number().finite().nullish(),
      notes: z.string().max(4_000).nullish(),
      markBusinessExpensesReviewed: z.boolean().nullish(),
      returnFiledDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullish(),
    }),
    async execute(input, ctx) {
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () =>
        upsertTaxYearProfile({
          year: input.year,
          filingStatus: input.filingStatus ?? undefined,
          residentState: input.residentState ?? undefined,
          residentLocality: input.residentLocality ?? undefined,
          partYearResident: input.partYearResident ?? undefined,
          hasW2: input.hasW2 ?? undefined,
          hasSelfEmployment: input.hasSelfEmployment ?? undefined,
          hasInvestments: input.hasInvestments ?? undefined,
          hasRental: input.hasRental ?? undefined,
          hasK1: input.hasK1 ?? undefined,
          hasDependents: input.hasDependents ?? undefined,
          deductionMethod: input.deductionMethod ?? undefined,
          priorYearAgi: input.priorYearAgi ?? undefined,
          priorYearStateAgi: input.priorYearStateAgi ?? undefined,
          priorYearFederalTax: input.priorYearFederalTax ?? undefined,
          priorYearStateTax: input.priorYearStateTax ?? undefined,
          priorYearLocalTax: input.priorYearLocalTax ?? undefined,
          withholdingFederalYtd: input.withholdingFederalYtd ?? undefined,
          withholdingStateYtd: input.withholdingStateYtd ?? undefined,
          withholdingLocalYtd: input.withholdingLocalYtd ?? undefined,
          notes: input.notes ?? undefined,
          markBusinessExpensesReviewed:
            input.markBusinessExpensesReviewed ?? undefined,
          returnFiledAt: input.returnFiledDate
            ? new Date(`${input.returnFiledDate}T00:00:00.000Z`)
            : undefined,
        }),
      );
      if (!result.ok) return { status: "error" as const, error: result.error };
      return { status: "ok" as const, profile: result.data };
    },
  }),
  record_tax_estimated_payment: defineTool({
    deferred: true,
    approval: once(),
    description:
      "Record or match an estimated tax payment in the tax workspace. Always asks for approval.",
    inputSchema: z.object({
      year: taxYear,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      jurisdiction: z.enum(["federal", "CA", "NY", "NYC", "CO"]),
      amount: z.number().positive().max(999_999_999).multipleOf(0.01),
      transactionId: z.string().min(1).nullish(),
      matchId: z.string().min(1).nullish(),
    }),
    async execute(input, ctx) {
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () => {
        const id = await recordEstimate({
          year: input.year,
          date: input.date,
          type: "estimated_payment",
          jurisdiction: input.jurisdiction,
          amount: input.amount,
          transactionId: input.transactionId ?? undefined,
          matchId: input.matchId ?? undefined,
          confirmed: true,
        });
        return { id };
      });
      if (!result.ok) return { status: "error" as const, error: result.error };
      return { status: "ok" as const, payment: result.data };
    },
  }),
};

export default defineDynamic(() => tools);
