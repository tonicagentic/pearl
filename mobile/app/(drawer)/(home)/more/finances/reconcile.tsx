import { Redirect } from "expo-router";

import { FinancesReconcileScreen } from "@/components/finances/finances-reconcile-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoreFinancesReconcileRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesReconcileScreen />
    </RequireSignedIn>
  );
}
