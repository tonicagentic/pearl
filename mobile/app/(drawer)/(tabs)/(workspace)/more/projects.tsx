import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreProjectsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/projects", params }} />;
}
