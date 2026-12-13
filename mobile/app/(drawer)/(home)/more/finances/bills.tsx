import { Redirect } from "expo-router";

import { FinancesBillsScreen } from "@/components/finances/finances-bills-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoreFinancesBillsRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesBillsScreen />
    </RequireSignedIn>
  );
}
