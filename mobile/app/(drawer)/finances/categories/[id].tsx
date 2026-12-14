import { Redirect, useLocalSearchParams } from "expo-router";

import { FinancesCategoryScreen } from "@/components/finances/finances-category-screen";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function FinancesCategoryRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = parseSingleParam(params.id);

  if (!FINANCES_ENABLED) return <Redirect href="/" />;
  if (!id) return <Redirect href=".." />;

  return (
    <RequireSignedIn>
      <FinancesCategoryScreen categoryRouteId={id} />
    </RequireSignedIn>
  );
}
