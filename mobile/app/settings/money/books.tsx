import { MoneyBooksScreen } from "@/components/settings/money/books-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Money → Books. */
export default function MoneyBooksRoute() {
  return (
    <RequireSignedIn>
      <MoneyBooksScreen />
    </RequireSignedIn>
  );
}
