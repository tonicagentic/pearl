import { FinancesAccountsListScreen } from "@/components/finances/finances-accounts-list-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function AccountsRoute() {
  return (
    <RequireSignedIn>
      <FinancesAccountsListScreen />
    </RequireSignedIn>
  );
}
