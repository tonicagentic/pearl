import { formatReportMoney as formatMoney } from "@/lib/finance/report-policy";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import {
  financesGroupHref,
  financesTransactionsHref,
} from "@/lib/finance/report-period";

export type SpendSankeyNodeKind = "spent" | "group";

export type SpendSankeyNode = {
  id: string;
  label: string;
  amount: number;
  amountLabel: string;
  kind: SpendSankeyNodeKind;
  href: string | null;
};

export type SpendSankeyLink = {
  source: string;
  target: string;
  value: number;
};

export type SpendSankeyGraph = {
  nodes: SpendSankeyNode[];
  links: SpendSankeyLink[];
  totalSpent: number;
  totalSpentLabel: string;
  label: string;
};

const SPENT_ID = "spent";

/** High-level spend flow only: Spent → group. Categories stay in the list below. */
export function buildSpendSankeyGraph(
  summary: MonthSpendSummary,
  opts?: {
    readonly transactionsBasePath?: string;
    readonly categoriesBasePath?: string;
    readonly groupBasePath?: string;
    readonly accountId?: string | null;
    readonly entityId?: string;
  },
): SpendSankeyGraph {
  const from = new Date(summary.from);
  const to = new Date(summary.to);
  const basePath = opts?.transactionsBasePath;
  const accountId = opts?.accountId?.trim() || undefined;
  const entityId = opts?.entityId;

  if (summary.totalSpent < 0.0001) {
    return {
      nodes: [],
      links: [],
      totalSpent: summary.totalSpent,
      totalSpentLabel: summary.totalSpentLabel,
      label: summary.label,
    };
  }

  const nodes: SpendSankeyNode[] = [
    {
      id: SPENT_ID,
      label: "Spent",
      amount: summary.totalSpent,
      amountLabel: formatMoney(summary.totalSpent),
      kind: "spent",
      href: financesTransactionsHref({
        from,
        to,
        year: summary.year,
        month: summary.month,
        accountId,
        entityId,
        spendOnly: true,
        basePath,
      }),
    },
  ];

  const links: SpendSankeyLink[] = [];

  for (const g of summary.groups) {
    if (g.amount < 0.0001) continue;
    const id = g.groupId ? `group:${g.groupId}` : `group-name:${g.name}`;
    nodes.push({
      id,
      label: g.name,
      amount: g.amount,
      amountLabel: formatMoney(g.amount),
      kind: "group",
      href: financesGroupHref({
        accountId,
        entityId,
        year: summary.year,
        month: summary.month,
        groupId: g.groupId ?? undefined,
        groupName: g.groupId ? undefined : g.name,
        basePath: opts?.groupBasePath,
      }),
    });
    links.push({ source: SPENT_ID, target: id, value: g.amount });
  }

  return {
    nodes,
    links,
    totalSpent: summary.totalSpent,
    totalSpentLabel: summary.totalSpentLabel,
    label: summary.label,
  };
}
