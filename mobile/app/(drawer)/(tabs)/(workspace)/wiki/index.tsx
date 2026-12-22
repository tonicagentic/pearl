import { router } from "expo-router";

import { WikiScreen } from "@/components/wiki/wiki-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Workspace → Wiki tree of personal documentation pages. */
export default function Wiki() {
  return (
    <RequireSignedIn>
      <WikiScreen
        leading="back"
        onBack={() => router.back()}
      />
    </RequireSignedIn>
  );
}
