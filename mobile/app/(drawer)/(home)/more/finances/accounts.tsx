import { Redirect } from "expo-router";

import { FinancesAccountsListScreen } from "@/components/finances/finances-accounts-list-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoreFinancesAccountsRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesAccountsListScreen />
    </RequireSignedIn>
  );
}
