import { Redirect, useLocalSearchParams } from "expo-router";

import { GoalDetailScreen } from "@/components/goals/goal-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/**
 * Goal pushed on the home stack from the Goals tab — native slide and the
 * system back button pop to that tab. No custom chevron, so the menu morphs.
 */
export default function HomeGoalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();

  if (!id || typeof id !== "string") {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <GoalDetailScreen goalId={id} entryFrom="overview" />
    </RequireSignedIn>
  );
}
