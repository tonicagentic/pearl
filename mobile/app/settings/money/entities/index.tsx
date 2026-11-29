import { MoneyEntitiesScreen } from "@/components/settings/money/entities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyEntitiesRoute() {
  return (
    <RequireSignedIn>
      <MoneyEntitiesScreen />
    </RequireSignedIn>
  );
}
