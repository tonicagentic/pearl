import { Redirect, useLocalSearchParams } from "expo-router";

import { ResponsibilityDetailScreen } from "@/components/responsibilities/responsibilities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** One area or checklist template. */
export default function ResponsibilityDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recordId = parseSingleParam(id);
  if (!recordId) return <Redirect href="/responsibilities" />;

  return (
    <RequireSignedIn>
      <ResponsibilityDetailScreen id={recordId} stack="drawer" />
    </RequireSignedIn>
  );
}
