import { ResponsibilitiesScreen } from "@/components/responsibilities/responsibilities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Drawer → areas, routines, and checklist templates. */
export default function ResponsibilitiesRoute() {
  return (
    <RequireSignedIn>
      <ResponsibilitiesScreen stack="drawer" />
    </RequireSignedIn>
  );
}
