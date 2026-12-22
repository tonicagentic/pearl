import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesAccountsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/accounts", params }} />;
}
