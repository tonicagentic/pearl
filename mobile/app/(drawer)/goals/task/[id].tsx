import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Native stack push from a goal detail on the Goals drawer stack. */
export default function GoalStackTaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const issueId = parseSingleParam(id);
  if (!issueId) {
    return <Redirect href="/goals" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={issueId} />
    </RequireSignedIn>
  );
}
