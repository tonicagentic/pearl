import { Redirect, useLocalSearchParams } from "expo-router";

import { BusinessDetailScreen } from "@/components/businesses/business-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Business detail pushed on home stack from Overview/More. */
export default function HomeBusinessDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hubId = parseSingleParam(id);
  if (!hubId) return <Redirect href="/" />;
  return (
    <RequireSignedIn>
      <BusinessDetailScreen hubId={hubId} entryFrom="overview" />
    </RequireSignedIn>
  );
}
