import { AppearanceScreen } from "@/components/settings/appearance-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Appearance. Theme preference (system / light / dark). */
export default function AppearanceRoute() {
  return (
    <RequireSignedIn>
      <AppearanceScreen />
    </RequireSignedIn>
  );
}
