import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Native stack push from a project detail Tasks tab. */
export default function ProjectStackTaskDetail() {
  const { id, taskId } = useLocalSearchParams<{
    id: string;
    taskId: string;
  }>();
  if (!taskId || typeof taskId !== "string") {
    return <Redirect href={id ? `/projects/${id}` : "/projects"} />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={taskId} />
    </RequireSignedIn>
  );
}
