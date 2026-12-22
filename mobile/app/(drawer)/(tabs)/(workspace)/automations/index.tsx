import { AutomationsScreen } from "@/components/automations/automations-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function AutomationsRoute() {
  return (
    <RequireSignedIn>
      <AutomationsScreen leading="back" />
    </RequireSignedIn>
  );
}
