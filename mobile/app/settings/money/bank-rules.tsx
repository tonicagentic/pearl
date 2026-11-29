import { FinancesClassifyScreen } from "@/components/finances/finances-classify-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Bank rules (includes contacts). */
export default function MoneyBankRulesRoute() {
  return (
    <RequireSignedIn>
      <FinancesClassifyScreen initialSegment="rules" />
    </RequireSignedIn>
  );
}
