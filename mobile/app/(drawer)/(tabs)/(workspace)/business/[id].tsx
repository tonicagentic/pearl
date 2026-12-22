import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Workspace-tab business route. */
export default function LegacyBusinessDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/businesses/[id]", params }} />;
}
