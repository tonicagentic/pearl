import { MoneyScreen } from "@/components/settings/money-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money index. */
export default function MoneyRoute() {
  return (
    <RequireSignedIn>
      <MoneyScreen />
    </RequireSignedIn>
  );
}
