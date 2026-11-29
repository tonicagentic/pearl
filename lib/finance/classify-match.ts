import { merchantKey } from "@/lib/finance/merchant-categorize";

export type BankRuleMatchType = "contains" | "starts_with" | "exact";

export type BankRuleRow = {
  id: string;
  name?: string;
  matchType: string;
  pattern: string;
  merchantId: string | null;
  contactId: string | null;
  categoryId: string | null;
  why: string | null;
  enabled: boolean;
  sortOrder: number;
};

export type ClassifyApply = {
  merchantId?: string | null;
  contactId?: string | null;
  categoryId?: string | null;
  why?: string | null;
  reason: string;
  ruleId?: string;
  ruleName?: string;
};

function normalizeMemo(memo: string | null | undefined) {
  return (memo ?? "").trim().toLowerCase();
}

export function bankRuleMatchesMemo(
  memo: string | null | undefined,
  rule: Pick<BankRuleRow, "matchType" | "pattern">,
): boolean {
  const hay = normalizeMemo(memo);
  const needle = rule.pattern.trim().toLowerCase();
  if (!hay || !needle) return false;
  switch (rule.matchType) {
    case "exact":
      return hay === needle;
    case "starts_with":
      return hay.startsWith(needle);
    case "contains":
    default:
      return hay.includes(needle);
  }
}

/** First enabled rule by sortOrder that matches the memo. */
export function matchBankRule(
  memo: string | null | undefined,
  rules: BankRuleRow[],
): ClassifyApply | null {
  const ordered = [...rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  for (const rule of ordered) {
    if (!bankRuleMatchesMemo(memo, rule)) continue;
    if (!rule.categoryId && !rule.contactId && !rule.merchantId && !rule.why) {
      continue;
    }
    return {
      merchantId: rule.merchantId,
      contactId: rule.contactId,
      categoryId: rule.categoryId,
      why: rule.why,
      reason: `Bank rule matched (${rule.matchType}: ${rule.pattern}).`,
      ruleId: rule.id,
      ruleName: rule.name?.trim() || rule.pattern,
    };
  }
  return null;
}

/** First matching enabled rule (even if it only identifies the group). */
export function findMatchingBankRule(
  memo: string | null | undefined,
  rules: BankRuleRow[],
): { id: string; name: string; sortOrder: number } | null {
  const ordered = [...rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  for (const rule of ordered) {
    if (!bankRuleMatchesMemo(memo, rule)) continue;
    return {
      id: rule.id,
      name: rule.name?.trim() || rule.pattern,
      sortOrder: rule.sortOrder,
    };
  }
  return null;
}

export type MerchantKeyRow = {
  key: string;
  merchantId: string;
  defaultContactId: string | null;
  defaultCategoryId: string | null;
};

/** Exact merchant_key hit via fingerprint / merchantKey of memo. */
export function matchMerchantDefaults(
  memo: string | null | undefined,
  keys: MerchantKeyRow[],
): ClassifyApply | null {
  const fp = merchantKey(memo);
  const hit = keys.find((k) => k.key === fp);
  if (!hit) return null;
  if (!hit.defaultCategoryId && !hit.defaultContactId) {
    return {
      merchantId: hit.merchantId,
      reason: `Merchant key "${fp}" matched (no defaults).`,
    };
  }
  return {
    merchantId: hit.merchantId,
    contactId: hit.defaultContactId,
    categoryId: hit.defaultCategoryId,
    reason: `Merchant key "${fp}" defaults applied.`,
  };
}
