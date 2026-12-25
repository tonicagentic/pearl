import { router } from "expo-router";

import { RoutinesHub } from "@/components/routines";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function RoutinesRoute() {
  return (
    <RequireSignedIn>
      <RoutinesHub leading="back" onBack={() => router.back()} stack="drawer" />
    </RequireSignedIn>
  );
}
