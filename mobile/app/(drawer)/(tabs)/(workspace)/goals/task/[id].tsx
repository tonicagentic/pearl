import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical task route. */
export default function LegacyGoalTaskRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/tasks/[id]", params }} />;
}
