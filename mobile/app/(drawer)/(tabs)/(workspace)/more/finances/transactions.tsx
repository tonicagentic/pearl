import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesTransactionsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/transactions", params }} />;
}
