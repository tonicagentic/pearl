import { Redirect } from "expo-router";

import { RequireSignedIn } from "@/src/require-signed-in";

/** Legacy Money hub → Banking (settings now lists Money sections directly). */
export default function MoneyRoute() {
  return (
    <RequireSignedIn>
      <Redirect href="/settings/money/bank-feeds" />
    </RequireSignedIn>
  );
}
