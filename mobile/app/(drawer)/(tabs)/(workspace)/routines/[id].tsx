import { Redirect, useLocalSearchParams } from "expo-router";

import { RoutineDetailScreen } from "@/components/routines";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function RoutineDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recordId = parseSingleParam(id);
  if (!recordId) return <Redirect href="/routines" />;
  return (
    <RequireSignedIn>
      <RoutineDetailScreen id={recordId} stack="drawer" />
    </RequireSignedIn>
  );
}
