import { Redirect, useLocalSearchParams } from "expo-router";

import { GoalDetailScreen } from "@/components/goals/goal-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/**
 * Goal pushed on the home stack from the Goals tab — native slide and the
 * system back button pop to that tab. No custom chevron, so the menu morphs.
 */
export default function HomeGoalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const goalId = parseSingleParam(id);

  if (!goalId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <GoalDetailScreen goalId={goalId} entryFrom="overview" />
    </RequireSignedIn>
  );
}
