import { DemoProfilesScreen } from "@/components/settings/demo-profiles-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function DemoProfiles() {
  return (
    <RequireSignedIn>
      <DemoProfilesScreen />
    </RequireSignedIn>
  );
}
