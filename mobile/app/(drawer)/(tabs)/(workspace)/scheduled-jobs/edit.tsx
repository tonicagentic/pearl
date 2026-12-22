import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyEditScheduledJobRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/automations/edit", params }} />;
}
