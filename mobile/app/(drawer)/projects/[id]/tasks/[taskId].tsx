import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Native stack push from a project detail Tasks tab. */
export default function ProjectStackTaskDetail() {
  const { id, taskId } = useLocalSearchParams<{
    id: string;
    taskId: string;
  }>();
  const projectId = parseSingleParam(id);
  const issueId = parseSingleParam(taskId);
  if (!issueId) {
    return (
      <Redirect
        href={projectId ? `/projects/${projectId}` : "/projects"}
      />
    );
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={issueId} />
    </RequireSignedIn>
  );
}
