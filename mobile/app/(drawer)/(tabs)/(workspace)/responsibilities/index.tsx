import { Redirect, useLocalSearchParams } from "expo-router";

/** Legacy deep-link alias. */
export default function LegacyResponsibilitiesRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/routines", params }} />;
}
