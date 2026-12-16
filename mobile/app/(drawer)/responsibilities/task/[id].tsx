import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Native stack push from a responsibility on the drawer stack. */
export default function ResponsibilityStackTaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const issueId = parseSingleParam(id);
  if (!issueId) {
    return <Redirect href="/responsibilities" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={issueId} />
    </RequireSignedIn>
  );
}
