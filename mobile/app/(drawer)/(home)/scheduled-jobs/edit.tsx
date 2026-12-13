import { AutomationEditorScreen } from "@/components/automations/automation-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function EditHomeScheduledJobRoute() {
  return (
    <RequireSignedIn>
      <AutomationEditorScreen />
    </RequireSignedIn>
  );
}
