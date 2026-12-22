import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreResponsibilitiesRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/responsibilities", params }} />;
}
