import { IdentityScreen } from "@/components/settings/identity-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function Identity() {
  return <RequireSignedIn><IdentityScreen /></RequireSignedIn>;
}
