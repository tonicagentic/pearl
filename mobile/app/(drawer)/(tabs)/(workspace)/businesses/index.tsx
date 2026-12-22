import { router } from "expo-router";

import { BusinessesScreenShell } from "@/components/businesses/businesses-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function BusinessesRoute() {
  return (
    <RequireSignedIn>
      <BusinessesScreenShell
        entryFrom="overview"
        onBack={() => router.back()}
      />
    </RequireSignedIn>
  );
}
