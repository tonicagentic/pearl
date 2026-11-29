import { MoneyLifestyleScreen } from "@/components/settings/money/lifestyle-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Lifestyle. */
export default function MoneyLifestyleRoute() {
  return (
    <RequireSignedIn>
      <MoneyLifestyleScreen />
    </RequireSignedIn>
  );
}