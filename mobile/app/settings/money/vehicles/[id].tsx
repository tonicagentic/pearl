import { useLocalSearchParams } from "expo-router";

import { MoneyVehicleDetailScreen } from "@/components/settings/money/vehicle-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyVehicleDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireSignedIn>
      <MoneyVehicleDetailScreen vehicleId={String(id)} />
    </RequireSignedIn>
  );
}
