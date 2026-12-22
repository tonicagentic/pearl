import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical task route. */
export default function LegacyProjectTaskRoute() {
  const { taskId, ...query } = useLocalSearchParams();
  return (
    <Redirect
      href={{
        pathname: "/tasks/[id]",
        params: { ...query, id: taskId },
      }}
    />
  );
}
