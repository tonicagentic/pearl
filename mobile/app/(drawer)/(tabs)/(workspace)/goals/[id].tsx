import { Redirect, useLocalSearchParams } from "expo-router";

import { GoalDetailScreen } from "@/components/goals/goal-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function GoalDetailRoute() {
  const { id } = useLocalSearchParams<{ readonly id: string }>();
  const goalId = parseSingleParam(id);

  if (!goalId) {
    return <Redirect href="/goals" />;
  }

  return (
    <RequireSignedIn>
      <GoalDetailScreen goalId={goalId} entryFrom="drawer" />
    </RequireSignedIn>
  );
}
