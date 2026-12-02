import { Redirect } from "expo-router";

import { ModelsScreen } from "@/components/settings/models-screen";
import { MODELS_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Models settings route; requires the auth gate (redirects home otherwise). */
export default function Models() {
  if (!MODELS_ENABLED) {
    return <Redirect href="/settings" />;
  }
  return (
    <RequireSignedIn>
      <ModelsScreen />
    </RequireSignedIn>
  );
}
