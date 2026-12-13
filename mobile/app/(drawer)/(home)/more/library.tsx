import { LibraryScreen } from "@/components/library/library-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More → Library (native back button). */
export default function MoreLibraryRoute() {
  return (
    <RequireSignedIn>
      <LibraryScreen leading="back" />
    </RequireSignedIn>
  );
}
