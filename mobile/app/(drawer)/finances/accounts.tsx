import { Redirect } from "expo-router";

/** Chart of accounts moved to Settings → Money. */
export default function FinancesAccountsRedirect() {
  return <Redirect href="/settings/money/chart-of-accounts" />;
}
