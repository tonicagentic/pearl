import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for links emitted by an early routines build. */
export default function RoutineTaskRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/tasks/[id]", params }} />;
}
