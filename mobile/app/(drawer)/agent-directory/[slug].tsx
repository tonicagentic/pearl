import { AgentTemplateDetailScreen } from "@/components/home/agent-template-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function AgentTemplateDetailRoute() {
  return (
    <RequireSignedIn>
      <AgentTemplateDetailScreen />
    </RequireSignedIn>
  );
}
