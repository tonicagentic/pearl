import { redirect } from "next/navigation";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Reads searchParams then redirects — cannot be instant-prerendered. */
export const instant = false;

/**
 * Legacy `/finances/transactions` URLs fold into the hub Transactions tab,
 * preserving drill-down query params (month, category, account, …).
 */
export default async function FinancesTransactionsRedirect({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const p = new URLSearchParams();
  p.set("tab", "accounts");
  for (const [key, value] of Object.entries(sp)) {
    if (key === "tab") continue;
    const v = Array.isArray(value) ? value[0] : value;
    if (v != null && v !== "") p.set(key, v);
  }
  redirect(`/finances?${p.toString()}`);
}
