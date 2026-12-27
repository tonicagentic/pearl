import { fingerprintMemo } from "@/lib/finance/merchant-categorize";
import { advanceBillNextDate } from "@/lib/finance/bill-match-dates";

const MIN_HITS = 3;
const AMOUNT_BUCKET = 0.05; // ±5% within cluster
const WEEKLY_MIN_HITS = 5;
const NOISY_MIN_HITS = 4;

/** Habitual purchases that can look periodic without being obligations. */
export const EVERYDAY_CATEGORIES = new Set([
  "coffee", "restaurants", "groceries", "rideshare", "fuel", "public-transit", "parking",
  "household-supplies", "clothing", "entertainment", "hobbies", "gifts", "trip-food", "travel-activities",
  "miscellaneous", "uncategorized",
]);

/** Money moved into savings is not a bill. */
export const NON_BILL_GROUPS = new Set(["savings-investments", "income"]);

export type DetectedBillCluster = {
  fingerprint: string;
  merchant: string;
  accountId: string;
  name: string;
  amount: number;
  cadence: "weekly" | "monthly" | "quarterly" | "semi_annual" | "annual";
  regular: boolean;
  categoryId: string | null;
  sampleTxnIds: string[];
  hitCount: number;
  lastSeenAt: Date;
  nextDate: Date;
};

export type BillDetectTxn = {
  id: string;
  accountId?: string;
  date: Date;
  amount: number;
  memo: string | null;
  categoryId: string | null;
  billId: string | null;
  categorySlug?: string | null;
  groupSlug?: string | null;
};

function startOfDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function daysBetween(a: Date, b: Date) {
  return Math.round(
    (startOfDay(a).getTime() - startOfDay(b).getTime()) /
      (1000 * 60 * 60 * 24),
  );
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

function titleFromFingerprint(fp: string, memo: string | null): string {
  const raw = (memo ?? fp).trim();
  if (!raw) return "Recurring payment";
  if (memo && memo.trim().length >= 3) {
    return memo.trim().replace(/\s+/g, " ").slice(0, 64);
  }
  return fp
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 64);
}

function inferCadence(
  sortedDates: Date[],
): DetectedBillCluster["cadence"] | null {
  if (sortedDates.length < MIN_HITS) return null;
  const gaps: number[] = [];
  for (let i = 1; i < sortedDates.length; i += 1) {
    gaps.push(Math.abs(daysBetween(sortedDates[i]!, sortedDates[i - 1]!)));
  }
  const med = median(gaps);
  if (med >= 5 && med <= 10) return "weekly";
  if (med >= 25 && med <= 40) return "monthly";
  if (med >= 80 && med <= 100) return "quarterly";
  if (med >= 150 && med <= 220) return "semi_annual";
  if (med >= 300 && med <= 400) return "annual";
  return null;
}

export function amountsCompatible(a: number, b: number) {
  const x = Math.abs(a);
  const y = Math.abs(b);
  if (x < 0.01 || y < 0.01) return false;
  return Math.abs(x - y) <= Math.max(0.01, Math.max(x, y) * AMOUNT_BUCKET);
}

/**
 * Pure clustering: group expense txns by merchant fingerprint + similar amount,
 * keep clusters with ≥3 hits and a recognizable cadence.
 */
export function detectBillClustersFromTxns(
  txns: readonly BillDetectTxn[],
  opts?: { existingBillKeys?: ReadonlySet<string> },
): DetectedBillCluster[] {
  const existing = opts?.existingBillKeys ?? new Set<string>();
  const byFp = new Map<string, BillDetectTxn[]>();

  for (const t of txns) {
    if (t.billId || !Number.isFinite(t.amount) || t.amount >= 0) continue;
    if (t.groupSlug && NON_BILL_GROUPS.has(t.groupSlug)) continue;
    const fp = fingerprintMemo(t.memo);
    if (fp === "unknown" || fp.length < 2) continue;
    const key = JSON.stringify([fp, t.accountId ?? ""]);
    const list = byFp.get(key) ?? [];
    list.push(t);
    byFp.set(key, list);
  }

  const out: DetectedBillCluster[] = [];

  for (const rows of byFp.values()) {
    const sortedByAmt = [...rows].sort(
      (a, b) => Math.abs(a.amount) - Math.abs(b.amount),
    );
    const used = new Set<string>();

    for (const seed of sortedByAmt) {
      if (used.has(seed.id)) continue;
      const group = sortedByAmt.filter(
        (r) => !used.has(r.id) && amountsCompatible(seed.amount, r.amount),
      );
      if (group.length < MIN_HITS) continue;
      for (const g of group) used.add(g.id);

      const dates = group
        .map((g) => g.date)
        .sort((a, b) => a.getTime() - b.getTime());
      const cadence = inferCadence(dates);
      if (!cadence) continue;
      if (cadence === "weekly" && group.length < WEEKLY_MIN_HITS) continue;
      // A few matching charges among many unrelated ones is usually coincidence.
      const first = dates[0]!.getTime();
      const last = dates[dates.length - 1]!.getTime();
      const members = new Set(group.map((g) => g.id));
      const unrelated = rows.filter((r) => !members.has(r.id) &&
        r.date.getTime() >= first && r.date.getTime() <= last).length;
      const noisy = unrelated > group.length;
      if (noisy && group.length < NOISY_MIN_HITS) continue;

      const amounts = group.map((g) => Math.abs(g.amount));
      const amount = Math.round(median(amounts) * 100) / 100;
      const categoryVotes = new Map<string, number>();
      for (const g of group) {
        if (!g.categoryId) continue;
        categoryVotes.set(
          g.categoryId,
          (categoryVotes.get(g.categoryId) ?? 0) + 1,
        );
      }
      let categoryId: string | null = null;
      let bestVotes = 0;
      for (const [id, votes] of categoryVotes) {
        if (votes > bestVotes) {
          bestVotes = votes;
          categoryId = id;
        }
      }

      const coverKey = `${categoryId ?? ""}:${amount.toFixed(2)}:${cadence}`;
      if (existing.has(coverKey)) continue;
      const amountKey = `*:${amount.toFixed(2)}:${cadence}`;
      if (existing.has(amountKey)) continue;

      const lastSeenAt = startOfDay(dates[dates.length - 1]!);
      const nextDate = advanceBillNextDate(lastSeenAt, cadence);
      const sample = group
        .slice()
        .sort((a, b) => b.date.getTime() - a.date.getTime())
        .slice(0, 5);

      const merchant = fingerprintMemo(seed.memo);
      const accountId = seed.accountId ?? "";
      // A plausible median alone can hide missed cycles and one-off purchases.
      const tolerance = cadence === "weekly" ? 1 : cadence === "monthly" ? 3 : 5;
      const everyday = group.some((g) => g.categorySlug && EVERYDAY_CATEGORIES.has(g.categorySlug)) ||
        group.every((g) => g.categorySlug === null);
      const regular = !everyday && !noisy && sample.every((row, i) => {
        const previous = sample[i + 1];
        return Math.abs(-row.amount - amount) <= Math.max(0.01, amount * 0.03) &&
          (!previous || Math.abs(daysBetween(row.date, advanceBillNextDate(previous.date, cadence))) <= tolerance);
      });
      out.push({
        fingerprint: JSON.stringify([merchant, accountId, cadence, Math.round(amount * 100)]),
        merchant,
        accountId,
        regular,
        name: titleFromFingerprint(merchant, sample[0]?.memo ?? null),
        amount,
        cadence,
        categoryId,
        sampleTxnIds: sample.map((s) => s.id),
        hitCount: group.length,
        lastSeenAt,
        nextDate,
      });
    }
  }

  return out.sort((a, b) => b.hitCount - a.hitCount);
}

/** Keep the strongest series for each merchant and account. */
export function strongestPerMerchant<T extends { merchant: string; accountId: string; regular: boolean; hitCount: number; lastSeenAt: Date }>(
  clusters: readonly T[],
): T[] {
  const best = new Map<string, T>();
  for (const cluster of clusters) {
    const key = JSON.stringify([cluster.merchant, cluster.accountId]);
    const prior = best.get(key);
    const score = (c: T) => [c.regular ? 1 : 0, c.lastSeenAt.getTime(), c.hitCount];
    const a = score(cluster);
    const b = prior ? score(prior) : null;
    const index = b ? a.findIndex((v, i) => v !== b[i]) : 0;
    if (!b || (index >= 0 && a[index]! > b[index]!)) best.set(key, cluster);
  }
  return [...best.values()];
}

export function parseSampleIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}
