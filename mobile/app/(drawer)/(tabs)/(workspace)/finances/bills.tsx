import { FinancesBillsScreen } from "@/components/finances/finances-bills-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function BillsRoute() {
  return (
    <RequireSignedIn>
      <FinancesBillsScreen />
    </RequireSignedIn>
  );
}
