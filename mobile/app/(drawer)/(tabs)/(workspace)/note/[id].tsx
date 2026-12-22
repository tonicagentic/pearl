import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical Workspace-tab note route. */
export default function LegacyNoteDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/notes/[id]", params }} />;
}
