import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreWikiRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/wiki", params }} />;
}
