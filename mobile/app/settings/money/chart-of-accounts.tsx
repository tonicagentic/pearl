import { FinancesAccountsPanel } from "@/components/finances/finances-accounts-screen";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Chart of accounts. */
export default function MoneyChartOfAccountsRoute() {
  return (
    <RequireSignedIn>
      <SheetScaffold>
        <FinancesAccountsPanel />
      </SheetScaffold>
    </RequireSignedIn>
  );
}
