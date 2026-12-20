import { Redirect, useLocalSearchParams } from "expo-router";

import { BusinessDetailScreen } from "@/components/businesses/business-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseEntryFrom, parseSingleParam } from "@/src/route-params";

export default function BusinessDetailRoute() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string | string[] }>();
  const hubId = parseSingleParam(id);
  if (!hubId) return <Redirect href="/businesses" />;
  return (
    <RequireSignedIn>
      <BusinessDetailScreen hubId={hubId} entryFrom={parseEntryFrom(from)} />
    </RequireSignedIn>
  );
}
