import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreResponsibilityDetailRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/routines/[id]", params }} />;
}
