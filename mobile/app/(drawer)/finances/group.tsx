import { FinancesGroupScreen } from "@/components/finances/finances-group-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function FinancesGroupRoute() {
  return (
    <RequireSignedIn>
      <FinancesGroupScreen />
    </RequireSignedIn>
  );
}
