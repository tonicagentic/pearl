import { FinancesReconcileScreen } from "@/components/finances/finances-reconcile-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function ReconcileRoute() {
  return (
    <RequireSignedIn>
      <FinancesReconcileScreen />
    </RequireSignedIn>
  );
}
