import { router } from "expo-router";

import { GoalsScreen } from "@/components/goals/goals-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Goals live under Workspace and return to the Workspace root. */
export default function GoalsRoute() {
  return (
    <RequireSignedIn>
      <GoalsScreen leading="back" onBack={() => router.back()} />
    </RequireSignedIn>
  );
}
