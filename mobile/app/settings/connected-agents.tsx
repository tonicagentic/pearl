import { ConnectedAgentsScreen } from "@/components/settings/connected-agents-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Connected agents settings route; requires the auth gate (redirects home otherwise). */
export default function ConnectedAgentsRoute() {
  return (
    <RequireSignedIn>
      <ConnectedAgentsScreen />
    </RequireSignedIn>
  );
}
