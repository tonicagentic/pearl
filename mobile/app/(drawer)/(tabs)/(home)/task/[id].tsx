import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Goals-tab task route. */
export default function LegacyTaskDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/tasks/[id]", params }} />;
}
