import { money, toCents } from "@/lib/finance/agent-money";
import { applyBrackets } from "../brackets";
import type { WorkpaperLine } from "../types";
import { buildPaymentSummary, pushWp, wp } from "./helpers";
import type { StateComputeContext, StateComputeResult, StateTaxModule } from "./types";

// https://www.ftb.ca.gov/forms/2025/2025-540-booklet.html (line 32)
export const caCreditLimit2025 = { single: 252203, mfs: 252203, mfj: 504411, hoh: 378310 };

/** California resident tax — gains taxed as ordinary; no preferential CG rate. */
export const caModule: StateTaxModule = {
  id: "CA",
  label: "California",
  compute(ctx: StateComputeContext): StateComputeResult {
    const limitations: string[] = [
      "CA starts from federal AGI with no other conformity adjustments modeled yet.",
      "California taxes capital gains as ordinary income (no federal preferential CG rates).",
      "CA uses projected current-year resident tax for the 90% test, not the prior-year table shortcut in 540-ES. Only personal exemption credits modeled.",
    ];
    if (ctx.residentLocality) {
      limitations.push(
        `Locality ${ctx.residentLocality} has no CA city income tax — ignored for estimates.`,
      );
    }

    const tables = ctx.tables.states.CA;
    const stdDed = tables.standardDeduction[ctx.status];
    const taxable = money(Math.max(0, ctx.federalAgi - stdDed));
    const incomeTax = money(applyBrackets(taxable, tables.brackets[ctx.status]));
    const mhThreshold = tables.mentalHealthThreshold ?? 1_000_000;
    const mhRate = tables.mentalHealthRate ?? 0.01;
    const mhTax =
      taxable > mhThreshold ? money((taxable - mhThreshold) * mhRate) : 0;
    const excess = Math.max(0, ctx.federalAgi - caCreditLimit2025[ctx.status]);
    const reduction = Math.ceil(excess / (ctx.status === "mfs" ? 1250 : 2500)) * 6;
    const exemption = Math.max(0, (ctx.year === 2025 ? 153 : 158) - reduction) * (ctx.status === "mfj" ? 2 : 1);
    const totalTax = money(Math.max(0, incomeTax - exemption) + mhTax);

    const workpapers: WorkpaperLine[] = [];
    pushWp(
      workpapers,
      wp("CA", "540", "13", "Federal AGI (from Form 1040)", ctx.federalAgi, "state_taxable"),
    );
    pushWp(workpapers, wp("CA", "540", "32", "Exemption credit", exemption, "state_tax"));
    pushWp(
      workpapers,
      wp("CA", "540", "18", "California standard deduction", stdDed, "state_taxable"),
    );
    pushWp(
      workpapers,
      wp("CA", "540", "19", "Taxable income", taxable, "state_taxable"),
    );
    pushWp(workpapers, wp("CA", "540", "31", "Tax", incomeTax, "state_tax"));
    if (mhTax > 0) {
      pushWp(
        workpapers,
        wp("CA", "540", "62", "Mental Health Services Tax", mhTax, "state_tax"),
      );
    }
    pushWp(workpapers, wp("CA", "540", "64", "Total tax", totalTax, "state_tax"));

    const pay = buildPaymentSummary({
      agi: ctx.federalAgi,
      taxableIncome: taxable,
      incomeTax,
      totalTax,
      mentalHealthTax: mhTax,
      priorYearTax: ctx.priorYearStateTax,
      estimatedPayments: ctx.estimatedPaymentsState,
      withholding: ctx.withholdingState,
      jurisdiction: "CA",
      status: ctx.status,
      priorYearAgi: ctx.priorYearAgi,
      otherPayments: ctx.otherPaymentsState,
    });

    pushWp(
      workpapers,
      wp("CA", "540", "71", "California income tax withheld", ctx.withholdingState, "totals"),
    );
    pushWp(
      workpapers,
      wp(
        "CA",
        "540",
        "72",
        "Estimated tax payments",
        ctx.estimatedPaymentsState,
        "totals",
      ),
    );
    pushWp(
      workpapers,
      wp("CA", "540", "97", "Overpaid (refund)", pay.refund, "totals"),
    );
    pushWp(
      workpapers,
      wp("CA", "540", "111", "Amount you owe", pay.balanceDue, "totals"),
    );

    const steps = [
      {
        id: "state_taxable",
        title: "California taxable income",
        californiaCents: toCents(taxable),
        stateCents: toCents(taxable),
        details: [
          { label: "CA standard deduction", amountCents: toCents(stdDed) },
          {
            label: "Federal QBI not subtracted for CA",
            amountCents: toCents(ctx.qbiDeduction),
          },
        ],
      },
      {
        id: "state_tax",
        title: "California tax + MHST",
        californiaCents: toCents(totalTax),
        stateCents: toCents(totalTax),
        details: [
          { label: "CA income tax", amountCents: toCents(incomeTax) },
          { label: "Personal exemption credit", amountCents: -toCents(exemption) },
          { label: "Mental Health Services Tax", amountCents: toCents(mhTax) },
        ],
      },
    ];

    return {
      jurisdiction: "CA",
      tax: totalTax,
      taxableIncome: taxable,
      incomeTax,
      mentalHealthTax: mhTax,
      workpapers,
      steps,
      limitations,
      forms: ["540", "Schedule CA (540)"],
      summary: { ...pay.summary, id: "CA" },
      local: null,
    };
  },
};
