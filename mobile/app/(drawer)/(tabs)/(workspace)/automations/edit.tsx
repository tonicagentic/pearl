import { AutomationEditorScreen } from "@/components/automations/automation-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function EditAutomationRoute() {
  return (
    <RequireSignedIn>
      <AutomationEditorScreen />
    </RequireSignedIn>
  );
}
