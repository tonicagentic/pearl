import { MoneyInsuranceScreen } from "@/components/settings/money/insurance-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyInsuranceRoute() {
  return (
    <RequireSignedIn>
      <MoneyInsuranceScreen />
    </RequireSignedIn>
  );
}
