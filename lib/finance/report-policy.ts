/** Plaid dates and manual YYYY-MM-DD entries are UTC calendar dates. */
export function reportMonth(year: number, month: number) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Invalid report month");
  }
  return {
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
  };
}

/** Keep historic accounts. Never convert foreign balances at an implicit 1:1 rate. */
export const postedCashWhere = {
  pending: false,
  account: { currency: "USD" },
  transferPairId: null,
  counterpartyAccountId: null,
  category: { isNot: { slug: { in: ["transfers", "credit-card-payments"] } } },
  type: { in: ["expense", "income", "refund", "tax_payment"] },
};

export const inboxWhere = {
  OR: [
    { categoryId: null },
    { category: { slug: "uncategorized" } },
    { category: { group: { kind: "inbox" } } },
  ],
};

// Keep the category checks together so each statement needs only one
// category lookup. A lifestyle group cannot also be an Inbox group.
export const budgetCategories = {
  group: { kind: "lifestyle", slug: { not: "taxes" } },
  slug: { notIn: [...postedCashWhere.category.isNot.slug.in, "uncategorized"] },
};

/** Lifestyle credits reduce spend. An uncategorized deposit isn't a refund. */
export function spendWhere(inboxOnly = false) {
  return {
    ...postedCashWhere,
    ...(inboxOnly
      ? { ...inboxWhere, type: "expense" }
      : {
          type: { in: ["expense", "income", "refund"] },
          category: budgetCategories,
        }),
  };
}

export const billPaymentWhere = {
  ...postedCashWhere,
  plaidReviewReason: null,
  type: { in: ["expense", "tax_payment"] },
  amount: { lt: 0 },
};

export function cents(amount: number) {
  return Math.round(amount * 100);
}

export function sumMoney(values: readonly number[]) {
  return values.reduce((sum, amount) => sum + cents(amount), 0) / 100;
}

export function formatReportMoney(amount: number, opts?: { signed?: boolean; currency?: string }) {
  if (!Number.isFinite(amount)) return "—";
  const currency = opts?.currency ?? "USD";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: currency === "USD" ? "symbol" : "code",
    minimumFractionDigits: cents(amount) % 100 === 0 ? 0 : undefined,
    signDisplay: opts?.signed ? "exceptZero" : "auto",
  }).format(cents(amount) / 100 || 0);
}

/** Return null for blank, malformed, negative, or sub-cent input. */
export function parseDollarInput(raw: string) {
  const text = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d{1,2})?$/.test(text) || !text) return null;
  const value = Number(text.replaceAll(",", ""));
  return Number.isSafeInteger(cents(value)) ? value : null;
}

export function validBillDate(raw: string) {
  if (!raw) return true;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw;
}

/** Reverse a descending ledger from the current posted balance. Debt is positive owed. */
export function postedRunningBalances(
  account: { type: string; balance: number },
  descending: readonly { id: string; amount: number; pending: boolean }[],
) {
  const direction = account.type === "credit" || account.type === "loan" ? -1 : 1;
  let running = cents(account.balance);
  const result = new Map<string, number>();
  for (const row of descending) {
    result.set(row.id, running / 100);
    if (!row.pending) running -= direction * cents(row.amount);
  }
  return result;
}
