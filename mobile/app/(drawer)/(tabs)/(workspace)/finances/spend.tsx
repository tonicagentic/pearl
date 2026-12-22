import { FinancesSpendScreen } from "@/components/finances/finances-spend-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function SpendRoute() {
  return (
    <RequireSignedIn>
      <FinancesSpendScreen />
    </RequireSignedIn>
  );
}
