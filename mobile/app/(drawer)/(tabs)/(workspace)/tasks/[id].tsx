import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function TaskDetailRoute() {
  const { id } = useLocalSearchParams<{ readonly id: string }>();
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
