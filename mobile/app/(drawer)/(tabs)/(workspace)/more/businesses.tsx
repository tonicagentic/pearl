import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreBusinessesRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/businesses", params }} />;
}
