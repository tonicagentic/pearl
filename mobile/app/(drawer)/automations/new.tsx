import { AutomationEditorScreen } from "@/components/automations/automation-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function NewAutomationRoute() {
  return (
    <RequireSignedIn>
      <AutomationEditorScreen />
    </RequireSignedIn>
  );
}
