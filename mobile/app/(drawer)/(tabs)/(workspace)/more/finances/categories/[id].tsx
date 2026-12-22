import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias; the canonical route owns the finance UI. */
export default function LegacyMoreFinanceCategoryRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/categories/[id]", params }} />;
}
