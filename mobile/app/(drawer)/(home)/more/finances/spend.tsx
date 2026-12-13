import { Redirect } from "expo-router";

import { FinancesSpendScreen } from "@/components/finances/finances-spend-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoreFinancesSpendRoute() {
  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FinancesSpendScreen />
    </RequireSignedIn>
  );
}
