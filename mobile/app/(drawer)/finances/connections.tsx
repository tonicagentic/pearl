import { Redirect } from "expo-router";

/** Bank feeds moved to Settings → Money. */
export default function FinancesConnectionsRedirect() {
  return <Redirect href="/settings/money/bank-feeds" />;
}
