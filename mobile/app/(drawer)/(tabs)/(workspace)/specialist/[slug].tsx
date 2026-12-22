import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Workspace-tab agent route. */
export default function LegacySpecialistRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/agents/[slug]", params }} />;
}
