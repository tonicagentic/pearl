import { useLocalSearchParams } from "expo-router";

import { MoneyEntityDetailScreen } from "@/components/settings/money/entity-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyEntityDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireSignedIn>
      <MoneyEntityDetailScreen entityId={String(id)} />
    </RequireSignedIn>
  );
}
