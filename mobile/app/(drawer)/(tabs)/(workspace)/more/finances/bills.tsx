import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesBillsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/bills", params }} />;
}
