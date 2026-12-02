import { Redirect } from "expo-router";

import { CapabilitiesScreen } from "@/components/settings/capabilities-screen";
import { CAPABILITIES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Capabilities settings route; requires the auth gate. */
export default function Capabilities() {
  if (!CAPABILITIES_ENABLED) {
    return <Redirect href="/settings" />;
  }
  return (
    <RequireSignedIn>
      <CapabilitiesScreen />
    </RequireSignedIn>
  );
}
