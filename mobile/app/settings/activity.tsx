import { ActivityScreen } from "@/components/settings/activity-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function SettingsActivityRoute() {
  return (
    <RequireSignedIn>
      <ActivityScreen />
    </RequireSignedIn>
  );
}
