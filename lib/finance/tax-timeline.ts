/** Due-date timeline items for the Finances Tax tab (old Pearl filings card). */
import type { TaxPlanning } from "./tax/planning-types";
import { installmentDates, taxDate, taxDateLabel, taxDay } from "./tax/year";

export type TaxTimelineUrgency = "overdue" | "due_soon" | "upcoming" | "filed";

export type TaxTimelineItem = {
  id: string;
  title: string;
  detail: string;
  dueAt: Date;
  dueLabel: string;
  daysUntil: number;
  urgency: TaxTimelineUrgency;
  kind: "estimate" | "filing" | "extension";
};

export type TaxTimelineSource = {
  planning?: TaxPlanning | null;
  year: number;
  fileDue: string;
  fileDueLabel: string;
  extensionDue: string;
  extensionDueLabel: string;
  returnFiledAt: string | null;
  filer: { residentState: string };
  dues: Array<{
    quarter: number;
    label: string;
    federal: string;
    state: string;
    federalLabel: string;
    stateLabel: string;
  }>;
};

function urgencyFor(
  days: number,
  filed: boolean,
): TaxTimelineUrgency {
  if (filed) return "filed";
  if (days < 0) return "overdue";
  if (days <= 30) return "due_soon";
  return "upcoming";
}

/** Build filing + estimated-payment due cards for a tax year. */
export function buildTaxTimeline(
  tax: TaxTimelineSource,
  asOf: Date = new Date(),
): TaxTimelineItem[] {
  const filed = Boolean(tax.returnFiledAt);
  const state = tax.filer.residentState;
  const today = taxDay(asOf, state);
  const daysUntil = (due: Date) => (due.getTime() - taxDate(today).getTime()) / 86400000;
  const items: TaxTimelineItem[] = [];
  if (!installmentDates(tax.year).length || !tax.fileDue) return items;

  if (!filed) {
    for (const due of tax.planning?.installments ?? []) {
      if (!due.remaining) continue;
      const dueAt = taxDate(due.dueDate);
      const days = daysUntil(dueAt);
      const label = due.jurisdiction === "federal" ? "Federal" : due.jurisdiction;
      items.push({
        id: `est-${due.jurisdiction}-${due.quarter}`,
        title: `${label} · Q${due.quarter} estimated`,
        detail: `Tax year ${tax.year} · $${due.remaining.toFixed(2)} of estimated target uncovered`,
        dueAt,
        dueLabel: taxDateLabel(dueAt),
        daysUntil: days,
        urgency: urgencyFor(days, false),
        kind: "estimate",
      });
    }
  }

  const fileDue = taxDate(tax.fileDue.slice(0, 10));
  const fileDays = daysUntil(fileDue);
  items.push({
    id: "file-federal",
    title: "Federal return",
    detail: filed
      ? `Filed ${tax.returnFiledAt}`
      : `Tax year ${tax.year} · original deadline`,
    dueAt: fileDue,
    dueLabel: taxDateLabel(fileDue),
    daysUntil: fileDays,
    urgency: urgencyFor(fileDays, filed),
    kind: "filing",
  });

  // NYC residents file the combined IT-201, not a second city return.
  if (["CA", "NY", "CO"].includes(state)) items.push({
    id: "file-state",
    title: tax.planning?.jurisdictions.some(r => r.jurisdiction === "NYC") ? "NY and NYC return" : `${state} state return`,
    detail: filed
      ? `Filed ${tax.returnFiledAt}`
      : `Tax year ${tax.year} · original deadline`,
    dueAt: fileDue,
    dueLabel: taxDateLabel(fileDue),
    daysUntil: fileDays,
    urgency: urgencyFor(fileDays, filed),
    kind: "filing",
  });

  if (!filed && tax.extensionDue) {
    const extDue = taxDate(tax.extensionDue.slice(0, 10));
    const extDays = daysUntil(extDue);
    items.push({
      id: "extension",
      title: "Extended filing deadline",
      detail: `Tax year ${tax.year} · if extended; payment still due by ${taxDateLabel(fileDue)}`,
      dueAt: extDue,
      dueLabel: taxDateLabel(extDue),
      daysUntil: extDays,
      urgency: urgencyFor(extDays, false),
      kind: "extension",
    });
  }

  return items.sort((a, b) => {
    if (a.urgency === "filed" && b.urgency !== "filed") return 1;
    if (b.urgency === "filed" && a.urgency !== "filed") return -1;
    return a.dueAt.getTime() - b.dueAt.getTime();
  });
}

export function daysUntilLabel(item: TaxTimelineItem): string {
  if (item.urgency === "filed") return "Filed";
  if (item.daysUntil < 0) return `${Math.abs(item.daysUntil)} days overdue`;
  if (item.daysUntil === 0) return "Due today";
  if (item.daysUntil === 1) return "1 day remaining";
  return `${item.daysUntil} days remaining`;
}
