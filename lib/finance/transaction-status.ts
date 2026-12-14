/** Legacy "cleared" is a row review, never a closed bank statement. */
export type RegisterStatus = "pending" | "inbox" | "categorized" | "cleared";

/** Map legacy URL/filter values onto current statuses. */
export function normalizeRegisterStatus(
  raw: string | null | undefined,
): RegisterStatus | "" {
  if (!raw) return "";
  if (raw === "reconciled") return "cleared";
  if (raw === "unreconciled") return "categorized";
  if (
    raw === "pending" ||
    raw === "inbox" ||
    raw === "categorized" ||
    raw === "cleared"
  ) {
    return raw;
  }
  return "";
}

export function isInboxCategory(opts: {
  categoryId: string | null;
  categorySlug: string | null;
  uncategorizedId: string | null;
}) {
  return (
    !opts.categoryId ||
    opts.categoryId === opts.uncategorizedId ||
    opts.categorySlug === "uncategorized"
  );
}

export function reviewBlocker(row: {
  pending: boolean;
  plaidReviewReason?: string | null;
  categoryId: string | null;
  categorySlug: string | null;
  uncategorizedId: string | null;
}) {
  if (row.pending) return "Wait for the bank to post this transaction.";
  if (row.plaidReviewReason) return "Resolve the bank change in Connected banks before review.";
  if (isInboxCategory(row)) return "Choose a category before marking this transaction reviewed.";
  return null;
}

export function resolveStatus(opts: {
  pending: boolean;
  categoryId: string | null;
  categorySlug: string | null;
  reconciledAt: Date | null;
  uncategorizedId: string | null;
}): RegisterStatus {
  if (opts.pending) return "pending";
  if (
    isInboxCategory({
      categoryId: opts.categoryId,
      categorySlug: opts.categorySlug,
      uncategorizedId: opts.uncategorizedId,
    })
  ) {
    return "inbox";
  }
  if (opts.reconciledAt) return "cleared";
  return "categorized";
}
