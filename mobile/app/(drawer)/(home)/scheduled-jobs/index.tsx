import { AutomationsScreen } from "@/components/automations/automations-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/**
 * Scheduled Jobs pushed onto the home stack from the Jobs view — native slide
 * transition and system back button back to Jobs.
 */
export default function HomeScheduledJobsRoute() {
  return (
    <RequireSignedIn>
      <AutomationsScreen leading="back" basePath="/scheduled-jobs" />
    </RequireSignedIn>
  );
}
