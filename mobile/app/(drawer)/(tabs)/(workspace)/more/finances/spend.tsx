import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesSpendRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/spend", params }} />;
}
