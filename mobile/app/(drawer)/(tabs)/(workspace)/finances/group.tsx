import { Redirect } from "expo-router";

import { FinancesGroupScreen } from "@/components/finances/finances-group-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function FinancesGroupRoute() {
  if (!FINANCES_ENABLED) return <Redirect href="/" />;
  return (
    <RequireSignedIn>
      <FinancesGroupScreen />
    </RequireSignedIn>
  );
}
