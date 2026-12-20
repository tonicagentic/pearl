import { BusinessesScreenShell } from "@/components/businesses/businesses-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More -> Businesses. */
export default function MoreBusinessesRoute() {
  return (
    <RequireSignedIn>
      <BusinessesScreenShell entryFrom="overview" />
    </RequireSignedIn>
  );
}
