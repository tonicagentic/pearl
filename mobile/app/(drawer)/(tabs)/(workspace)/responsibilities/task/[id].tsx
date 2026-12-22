import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical task route. */
export default function LegacyResponsibilityTaskRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/tasks/[id]", params }} />;
}
