import { useLocalSearchParams } from "expo-router";

import { MoneyHomeDetailScreen } from "@/components/settings/money/home-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function MoneyHomeDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireSignedIn>
      <MoneyHomeDetailScreen homeId={String(id)} />
    </RequireSignedIn>
  );
}
