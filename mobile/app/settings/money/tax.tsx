import { MoneyTaxScreen } from "@/components/settings/money/tax-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyTaxRoute() {
  return (
    <RequireSignedIn>
      <MoneyTaxScreen />
    </RequireSignedIn>
  );
}
