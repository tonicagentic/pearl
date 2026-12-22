import { DataScreen } from "@/components/settings/data-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function DataRoute() {
  return (
    <RequireSignedIn>
      <DataScreen />
    </RequireSignedIn>
  );
}
