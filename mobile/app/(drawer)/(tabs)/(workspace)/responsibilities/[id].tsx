import { Redirect, useLocalSearchParams } from "expo-router";

/** Legacy deep-link alias. */
export default function LegacyResponsibilityDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/routines/[id]", params }} />;
}
