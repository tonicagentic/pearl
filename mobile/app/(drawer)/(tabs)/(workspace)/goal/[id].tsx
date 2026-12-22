import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Workspace goal detail route. */
export default function LegacyGoalDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/goals/[id]", params }} />;
}
