import { MoneyVehiclesScreen } from "@/components/settings/money/vehicles-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyVehiclesRoute() {
  return (
    <RequireSignedIn>
      <MoneyVehiclesScreen />
    </RequireSignedIn>
  );
}
