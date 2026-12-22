import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Projects-tab detail route. */
export default function LegacyProjectDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/projects/[id]", params }} />;
}
