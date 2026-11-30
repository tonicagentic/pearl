import { Redirect, useLocalSearchParams } from "expo-router";

/** Legacy /finances/transactions → hub with query params preserved. */
export default function FinancesTransactionsRedirect() {
  const params = useLocalSearchParams();
  const next = new URLSearchParams();
  next.set("tab", "accounts");
  for (const key of ["from", "to", "accountId", "year", "month"] as const) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string" && value.length > 0) {
      next.set(key, value);
    }
  }
  const qs = next.toString();
  return <Redirect href={(`/finances?${qs}`) as never} />;
}
