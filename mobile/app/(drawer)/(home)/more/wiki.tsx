import { WikiScreen } from "@/components/wiki/wiki-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More → Wiki (native back button). */
export default function MoreWikiRoute() {
  return (
    <RequireSignedIn>
      <WikiScreen leading="back" />
    </RequireSignedIn>
  );
}
