import { router } from "expo-router";

import { FinancesScreen } from "@/components/finances/finances-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Workspace → Finances month spend (stack redirects home when gated off). */
export default function Finances() {
  return (
    <RequireSignedIn>
      <FinancesScreen
        leading="back"
        onBack={() => router.back()}
      />
    </RequireSignedIn>
  );
}
