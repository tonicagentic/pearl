import { router } from "expo-router";

import { ResponsibilitiesScreen } from "@/components/responsibilities/responsibilities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Workspace → areas, routines, and checklist templates. */
export default function ResponsibilitiesRoute() {
  return (
    <RequireSignedIn>
      <ResponsibilitiesScreen
        leading="back"
        onBack={() => router.back()}
        stack="drawer"
      />
    </RequireSignedIn>
  );
}
