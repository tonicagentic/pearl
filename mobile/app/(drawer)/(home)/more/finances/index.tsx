import { Redirect } from "expo-router";

import { FinancesScreen } from "@/components/finances/finances-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More → Finances (native back button). */
export default function MoreFinancesRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesScreen leading="back" />
    </RequireSignedIn>
  );
}
