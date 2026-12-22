import { AboutScreen } from "@/components/settings/about-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function AboutRoute() {
  return (
    <RequireSignedIn>
      <AboutScreen />
    </RequireSignedIn>
  );
}
