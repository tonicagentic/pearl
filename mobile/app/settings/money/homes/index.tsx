import { MoneyHomesScreen } from "@/components/settings/money/homes-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyHomesRoute() {
  return (
    <RequireSignedIn>
      <MoneyHomesScreen />
    </RequireSignedIn>
  );
}
