import { useLocalSearchParams } from "expo-router";

import { QuotesScreen } from "@/components/settings/quotes-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function Quotes() {
  const { item } = useLocalSearchParams<{ item?: string | string[] }>();
  return (
    <RequireSignedIn>
      <QuotesScreen initialItem={Array.isArray(item) ? item[0] : item} />
    </RequireSignedIn>
  );
}
