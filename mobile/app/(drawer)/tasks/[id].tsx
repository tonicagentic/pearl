import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function TaskDetail() {
  const { id, returnTo: returnToRaw } = useLocalSearchParams<{
    id: string;
    returnTo?: string | string[];
  }>();
  const returnTo =
    typeof returnToRaw === "string"
      ? returnToRaw
      : Array.isArray(returnToRaw)
        ? returnToRaw[0]
        : undefined;

  if (!id || typeof id !== "string") {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={id} returnTo={returnTo} />
    </RequireSignedIn>
  );
}
