import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyScheduledJobsRoute() {
  const params = useLocalSearchParams();
  return <Redirect href={{ pathname: "/automations", params }} />;
}
