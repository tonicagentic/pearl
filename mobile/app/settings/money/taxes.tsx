import { MoneyTaxesScreen } from "@/components/settings/money/taxes-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Tax. */
export default function MoneyTaxesRoute() {
  return (
    <RequireSignedIn>
      <MoneyTaxesScreen />
    </RequireSignedIn>
  );
}
