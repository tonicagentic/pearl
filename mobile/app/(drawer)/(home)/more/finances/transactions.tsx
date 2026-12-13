import { Redirect } from "expo-router";

import { FinancesTransactionsScreen } from "@/components/finances/finances-transactions-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoreFinancesTransactionsRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesTransactionsScreen />
    </RequireSignedIn>
  );
}
