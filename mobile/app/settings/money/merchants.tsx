import { FinancesClassifyScreen } from "@/components/finances/finances-classify-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Merchants. */
export default function MoneyMerchantsRoute() {
  return (
    <RequireSignedIn>
      <FinancesClassifyScreen initialSegment="merchants" />
    </RequireSignedIn>
  );
}
