import { Redirect, useLocalSearchParams } from "expo-router";

import { FinancesCategoryScreen } from "@/components/finances/finances-category-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function FinancesCategoryRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = parseSingleParam(params.id);

  if (!id) {
    return <Redirect href="/finances" />;
  }

  return (
    <RequireSignedIn>
      <FinancesCategoryScreen categoryRouteId={id} />
    </RequireSignedIn>
  );
}
