import { router } from "expo-router";

import { LibraryScreen } from "@/components/library/library-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Workspace → Library inbox of durable agent files and images. */
export default function Library() {
  return (
    <RequireSignedIn>
      <LibraryScreen
        leading="back"
        onBack={() => router.back()}
      />
    </RequireSignedIn>
  );
}
