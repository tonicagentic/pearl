import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Native stack push from a goal/project opened on the home overview stack. */
export default function HomeStackTaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const issueId = parseSingleParam(id);
  if (!issueId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={issueId} />
    </RequireSignedIn>
  );
}
