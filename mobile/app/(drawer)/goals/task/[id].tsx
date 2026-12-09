import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Native stack push from a goal detail on the Goals drawer stack. */
export default function GoalStackTaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id || typeof id !== "string") {
    return <Redirect href="/goals" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={id} />
    </RequireSignedIn>
  );
}
