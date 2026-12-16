import { Redirect, useLocalSearchParams } from "expo-router";

import { ResponsibilityDetailScreen } from "@/components/responsibilities/responsibilities-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Area or checklist template opened from More. Back returns to More. */
export default function MoreResponsibilityDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recordId = parseSingleParam(id);
  if (!recordId) return <Redirect href="/more/responsibilities" />;

  return (
    <RequireSignedIn>
      <ResponsibilityDetailScreen id={recordId} stack="more" />
    </RequireSignedIn>
  );
}
