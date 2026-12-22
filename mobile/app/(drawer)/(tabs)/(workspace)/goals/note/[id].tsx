import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical note route. */
export default function LegacyGoalNoteRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/notes/[id]", params }} />;
}
