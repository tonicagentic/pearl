import { FinancesTransactionsScreen } from "@/components/finances/finances-transactions-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function TransactionsRoute() {
  return (
    <RequireSignedIn>
      <FinancesTransactionsScreen />
    </RequireSignedIn>
  );
}
