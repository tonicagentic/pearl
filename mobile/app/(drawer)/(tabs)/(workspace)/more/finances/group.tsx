import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias; the canonical route owns the finance UI. */
export default function LegacyMoreFinancesGroupRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/group", params }} />;
}
