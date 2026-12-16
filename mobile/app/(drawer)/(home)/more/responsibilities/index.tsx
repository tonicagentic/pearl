import { ResponsibilitiesScreen } from "@/components/responsibilities/responsibilities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More → Responsibilities (native back button). */
export default function MoreResponsibilitiesRoute() {
  return (
    <RequireSignedIn>
      <ResponsibilitiesScreen leading="back" stack="more" />
    </RequireSignedIn>
  );
}
