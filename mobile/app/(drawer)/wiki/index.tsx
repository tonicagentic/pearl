import { WikiScreen } from "@/components/wiki/wiki-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Drawer → Wiki tree of personal documentation pages. */
export default function Wiki() {
  return (
    <RequireSignedIn>
      <WikiScreen />
    </RequireSignedIn>
  );
}
