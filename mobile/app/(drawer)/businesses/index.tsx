import { BusinessesScreen } from "@/components/businesses/businesses-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function BusinessesRoute() {
  return (
    <RequireSignedIn>
      <BusinessesScreen />
    </RequireSignedIn>
  );
}
