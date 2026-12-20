import {
  buildTransactionsListPayload,
  resolveFinancesTransactionFilters,
} from "@/lib/finance/api-v1-ledger";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

/** Filtered txn list for Finances Sankey drilldown (web + mobile). */
export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const searchParams = new URL(request.url).searchParams;
    const filters = await resolveFinancesTransactionFilters(searchParams);
    const includeMetaRaw = searchParams.get("includeMeta");
    const includeMeta = includeMetaRaw == null
      ? true
      : ["1", "true"].includes(includeMetaRaw);
    // Empty categoryIds after group resolve → empty page, not unfiltered month.
    if (
      filters.categoryIds &&
      filters.categoryIds.length === 0 &&
      !filters.inboxOnly
    ) {
      return Response.json({
        items: [],
        nextCursor: null,
        hasMore: false,
        filterOptions: { accounts: [], entities: [], categories: [] },
      });
    }
    const payload = await buildTransactionsListPayload(filters, {
      includeFilterOptions: includeMeta,
      includeFreshness: includeMeta,
    });
    return Response.json(payload);
  });
}
