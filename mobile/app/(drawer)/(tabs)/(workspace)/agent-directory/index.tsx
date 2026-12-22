import { AgentDirectoryScreen } from "@/components/home/agent-directory-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function AgentDirectoryIndexRoute() {
  return (
    <RequireSignedIn>
      <AgentDirectoryScreen />
    </RequireSignedIn>
  );
}
