import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances", params }} />;
}
