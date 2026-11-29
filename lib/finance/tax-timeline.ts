/** Due-date timeline items for the Finances Tax tab (old Pearl filings card). */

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

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysUntil(due: Date, asOf: Date) {
  const ms =
    startOfDay(due).getTime() - startOfDay(asOf).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

function urgencyFor(
  days: number,
  filed: boolean,
): TaxTimelineUrgency {
  if (filed) return "filed";
  if (days < 0) return "overdue";
  if (days <= 30) return "due_soon";
  return "upcoming";
}

function formatDueLabel(iso: string, fallback: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

/** Build filing + estimated-payment due cards for a tax year. */
export function buildTaxTimeline(
  tax: TaxTimelineSource,
  asOf: Date = new Date(),
): TaxTimelineItem[] {
  const filed = Boolean(tax.returnFiledAt);
  const state = tax.filer.residentState || "State";
  const items: TaxTimelineItem[] = [];

  for (const due of tax.dues) {
    const federalDue = new Date(due.federal);
    const fedDays = daysUntil(federalDue, asOf);
    items.push({
      id: `est-fed-${due.quarter}`,
      title: `Federal · ${due.label} estimated`,
      detail: `Tax year ${tax.year}`,
      dueAt: federalDue,
      dueLabel: formatDueLabel(due.federal, due.federalLabel),
      daysUntil: fedDays,
      urgency: urgencyFor(fedDays, false),
      kind: "estimate",
    });

    const stateDue = new Date(due.state);
    const stateSameDay =
      startOfDay(stateDue).getTime() === startOfDay(federalDue).getTime();
    if (!stateSameDay) {
      const stateDays = daysUntil(stateDue, asOf);
      items.push({
        id: `est-state-${due.quarter}`,
        title: `${state} · ${due.label} estimated`,
        detail: `Tax year ${tax.year}`,
        dueAt: stateDue,
        dueLabel: formatDueLabel(due.state, due.stateLabel),
        daysUntil: stateDays,
        urgency: urgencyFor(stateDays, false),
        kind: "estimate",
      });
    } else {
      items[items.length - 1] = {
        ...items[items.length - 1]!,
        title: `Federal & ${state} · ${due.label} estimated`,
      };
    }
  }

  const fileDue = new Date(tax.fileDue);
  const fileDays = daysUntil(fileDue, asOf);
  items.push({
    id: "file-federal",
    title: "Federal return",
    detail: filed
      ? `Filed ${tax.returnFiledAt}`
      : `Tax year ${tax.year} · original deadline`,
    dueAt: fileDue,
    dueLabel: formatDueLabel(tax.fileDue, tax.fileDueLabel),
    daysUntil: fileDays,
    urgency: urgencyFor(fileDays, filed),
    kind: "filing",
  });

  items.push({
    id: "file-state",
    title: `${state} state return`,
    detail: filed
      ? `Filed ${tax.returnFiledAt}`
      : `Tax year ${tax.year} · original deadline`,
    dueAt: fileDue,
    dueLabel: formatDueLabel(tax.fileDue, tax.fileDueLabel),
    daysUntil: fileDays,
    urgency: urgencyFor(fileDays, filed),
    kind: "filing",
  });

  if (!filed) {
    const extDue = new Date(tax.extensionDue);
    const extDays = daysUntil(extDue, asOf);
    items.push({
      id: "extension",
      title: "Extended return deadline",
      detail: `Tax year ${tax.year} · if extension filed`,
      dueAt: extDue,
      dueLabel: formatDueLabel(tax.extensionDue, tax.extensionDueLabel),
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
