import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Bank feeds. */
export default function MoneyBankFeedsRoute() {
  return (
    <RequireSignedIn>
      <SheetScaffold>
        <FinancesConnectionsPanel />
      </SheetScaffold>
    </RequireSignedIn>
  );
}
