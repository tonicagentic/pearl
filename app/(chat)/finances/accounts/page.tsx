import { redirect } from "next/navigation";

/** Chart of accounts moved to Settings → Money. */
export default function FinancesAccountsRedirect() {
  redirect("/settings/money/chart-of-accounts");
}
