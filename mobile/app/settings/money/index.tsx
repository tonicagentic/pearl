import { FinancesSettingsScreen } from "@/components/settings/money/finances-settings-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Finances hub (Banking, Categorization, Taxes). */
export default function MoneyRoute() {
  return (
    <RequireSignedIn>
      <FinancesSettingsScreen />
    </RequireSignedIn>
  );
}
