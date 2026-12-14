import { fromCents } from "@/lib/finance/agent-money";
import { loadTaxPlanning } from "@/lib/finance/tax-estimator";
import { filingReview } from "./document-service";
import type { TaxComputation, WorkpaperLine } from "./types";

// Treat payer/model/user labels as plain text, never remote images or links.
function text(value: string) {
  return value.replace(/\s+/g, " ").replace(/[\\`*_{}[\]()<>|!#]/g, "\\$&");
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function workpapersToMarkdown(computation: TaxComputation): string {
  const { planning } = computation;
  const lines: string[] = [
    `## Calculation · ${planning.status} as of ${planning.asOf}`,
    `Filing status: ${computation.filingStatus} · Residence: ${text(computation.residentState)} ${text(computation.residentLocality ?? "")}`,
    "",
  ];
  for (const row of planning.jurisdictions) {
    lines.push(`- ${row.jurisdiction}: estimated tax ${usd(row.liability)}, withheld ${usd(row.withholding)}, estimated payments ${usd(row.paidEstimates)}, other payments ${usd(row.otherPayments)}, balance due ${usd(row.balanceDue)}, refund ${usd(row.refund)}`);
  }
  for (const n of [...planning.missingInputs, ...planning.assumptions, ...computation.limitations]) {
    lines.push(`- ${text(n)}`);
  }
  for (const source of planning.sources) lines.push(`- ${text(source.label)}: ${text(source.url)}`);
  if (planning.status !== "estimate") {
    lines.push("", "Detailed form calculations withheld: incomplete or unsupported coverage.");
    return lines.join("\n");
  }
  if (planning.totals) {
    lines.push(`Combined estimated tax: ${usd(planning.totals.liability)}`);
    lines.push("");
  }

  lines.push("## Calculation steps", "");
  for (const step of computation.steps) {
    lines.push(`### ${text(step.title)}`);
    if (step.description) lines.push(text(step.description));
    if (step.federalCents != null) {
      lines.push(`- Federal: $${fromCents(step.federalCents).toFixed(2)}`);
    }
    const stateCents = step.stateCents ?? (computation.residentState === "CA" ? step.californiaCents : null);
    if (stateCents != null) lines.push(`- State: ${usd(fromCents(stateCents))}`);
    if (step.localCents != null) lines.push(`- Local: ${usd(fromCents(step.localCents))}`);
    if (step.details?.length) {
      for (const d of step.details) {
        lines.push(`  - ${text(d.label)}: $${fromCents(d.amountCents).toFixed(2)}`);
      }
    }
    lines.push("");
  }

  lines.push("## Forms", "");
  const byForm = groupByForm(computation.workpapers);
  for (const [key, rows] of byForm) {
    const [jurisdiction, form] = key.split("::");
    lines.push(`### ${form} (${jurisdiction})`, "");
    lines.push("| Line | Label | Amount |");
    lines.push("| --- | --- | ---: |");
    for (const r of rows) {
      lines.push(
        `| ${text(r.line)} | ${text(r.label)} | $${fromCents(r.amountCents).toFixed(2)} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Generated on request, never persisted or shared by URL. No original files,
 * private storage handles, taxpayer identity fields or arbitrary notes. */
export async function accountantWorkpapers(year: number) {
  const sources = await loadTaxPlanning(year);
  const { yearProfile: profile, activities, gains, expenses, events, bundle, planning } = sources;
  const review = await filingReview(year, sources);
  const output = [
    `# Private tax workpapers · ${year}`, "",
    "Accountant review only. USD estimates, not a tax return or filing confirmation.",
    "Document boxes are supporting detail, not additional income or payments. Only committed lines affect posted totals.",
    "", "## Outstanding checks", ...review.checklist.map((s) => `- ${text(s)}`),
    "- Verify source documents, adjustments, deductions, payments and coverage independently.",
    "", "## Year inputs",
  ];
  output.push(`- Filing status: ${text(profile.filingStatus ?? "not confirmed")}. Residence: ${text(profile.residentState ?? "not confirmed")} ${text(profile.residentLocality ?? "")}.`,
    `- Deduction method: ${text(profile.deductionMethod)}. Business expenses reviewed: ${profile.businessExpensesReviewedAt ? "yes" : "no"}.`,
    `- Withholding totals: federal ${usd(profile.withholdingFederalYtd)}, state ${usd(profile.withholdingStateYtd)}, local ${usd(profile.withholdingLocalYtd)}.`);
  for (const a of activities) {
    const entity = review.entities.find((e) => e.id === a.entityId);
    output.push(`- ${text(entity?.name ?? "Check entity")} · ${text(a.label)} (${text(a.taxCharacter || a.formType)}): ${usd(a.profit)}`);
    if (a.grossReceipts != null) output.push(`  - Gross receipts: ${usd(a.grossReceipts)}`);
    if (a.expenses != null) output.push(`  - Expenses: ${usd(a.expenses)}`);
    if (a.formType === "w2") output.push(`  - Box 3: ${a.ssWages ?? "unknown"}, box 5: ${a.medicareWages ?? "unknown"}`);
    for (const expense of expenses.filter((item) => item.activityId === a.id)) {
      output.push(`  - ${text(expense.category)}: ${usd(expense.amount)} before limits`);
    }
  }
  for (const gain of gains) {
    output.push(`- ${text(gain.description)} (${text(gain.term)}): proceeds ${usd(gain.proceeds)}, basis ${usd(gain.basis)}`);
  }
  for (const event of events) {
    const amount = event.type === "security_sale"
      ? `${text(event.term ?? "unknown term")} proceeds ${event.proceeds ?? "unknown"}, basis ${event.basis ?? "unknown"}`
      : usd(event.amount);
    output.push(`- ${event.date.toISOString().slice(0, 10)} · ${text(event.type)} · ${text(event.jurisdiction ?? "unassigned")}: ${amount}`);
  }
  output.push("", "## Supporting boxes");
  for (const doc of review.documents.filter((item) => item.status !== "rejected")) {
    const entity = review.entities.find((e) => e.id === doc.entityId);
    output.push(`- ${text(entity?.name ?? "Unassigned")} · ${text(doc.payerName || "Unknown payer")} · ${text(doc.formKind)} (${text(doc.status)})`);
    for (const line of doc.lines.filter((item) => item.status !== "rejected")) {
      const amount = line.target === "capital_gain"
        ? `${line.term ?? "term unknown"} proceeds ${line.proceeds ?? "unknown"}, basis ${line.basis ?? "unknown"}`
        : `${line.taxCharacter ?? "unknown"} ${line.amount ?? "unknown"}`;
      const wageBoxes = line.taxCharacter === "w2_wages" ? `, box 3 ${line.ssWages ?? "unknown"}, box 5 ${line.medicareWages ?? "unknown"}` : "";
      output.push(`  - ${text(line.sourceBox ?? "")} · ${text(line.label ?? "")} (${text(line.status)}): ${text(amount + wageBoxes)}`);
    }
  }
  output.push("", bundle ? workpapersToMarkdown(bundle.computation) : `Calculation unavailable (${planning.status}). See outstanding checks.`);
  return output.join("\n");
}

function groupByForm(workpapers: WorkpaperLine[]) {
  const map = new Map<string, WorkpaperLine[]>();
  for (const w of workpapers) {
    const key = `${w.jurisdiction}::${w.form}`;
    const list = map.get(key) ?? [];
    list.push(w);
    map.set(key, list);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}
