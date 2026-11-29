import { currentYearMonth } from "@/lib/finance/money";
import { parseReportPeriod, periodBounds } from "@/lib/finance/reports";
import { prisma } from "@/lib/finance/prisma";
import type { ReportSearchParams } from "@/lib/finance/report-period";

export type { ReportSearchParams };

export async function resolveReportContext(sp: ReportSearchParams) {
  const period = parseReportPeriod(sp);
  const { from, to, label } = periodBounds(period);
  const now = currentYearMonth();
  const year =
    period.kind === "custom"
      ? from.getFullYear()
      : period.kind === "month" || period.kind === "quarter" || period.kind === "ytd"
        ? period.year
        : now.year;
  const month = period.kind === "month" ? period.month : now.month;
  const quarter = period.kind === "quarter" ? period.quarter : 1;
  const entityId = sp.entityId || undefined;
  const entities = await prisma.entity.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return { period, from, to, label, year, month, quarter, entityId, entities };
}
