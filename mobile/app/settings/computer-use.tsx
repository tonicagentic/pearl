import { Redirect } from "expo-router";

import { ComputerUseScreen } from "@/components/settings/computer-use-screen";
import { CODER_SETTINGS_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Computer Use settings route; requires the auth gate. */
export default function ComputerUse() {
  if (!CODER_SETTINGS_ENABLED) {
    return <Redirect href="/settings" />;
  }
  return (
    <RequireSignedIn>
      <ComputerUseScreen />
    </RequireSignedIn>
  );
}
