import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreLibraryRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/library", params }} />;
}
