import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyNewScheduledJobRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/automations/new", params }} />;
}
