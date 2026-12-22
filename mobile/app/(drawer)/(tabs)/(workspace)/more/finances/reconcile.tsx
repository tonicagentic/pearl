import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyMoreFinancesReconcileRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/finances/reconcile", params }} />;
}
