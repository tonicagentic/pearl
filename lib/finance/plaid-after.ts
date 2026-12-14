import { after } from "next/server";
import { withUserDb } from "./db";
import { revalidateFinanceSpend } from "./spend-cache";

/** Register only after the import transaction has committed. Next propagates
 * async context to `after`; a finished finance transaction must not leak in. */
export function deferPlaidClassification(
  userId: string,
  changes: { added?: number; modified?: number; removed?: number },
) {
  if (!changes.added && !changes.modified && !changes.removed) return false;
  after(async () => {
    try {
      const { runClassifyAfterLedgerChange } = await import("./agent-coach");
      await withUserDb(userId, () => runClassifyAfterLedgerChange(changes));
      revalidateFinanceSpend(userId);
    } catch {
      // Daily books also picks up unclassified records.
      console.warn("[plaid] Post-import classification failed");
    }
  });
  return true;
}
