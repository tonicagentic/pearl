import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Native stack push from a goal/project opened on the home overview stack. */
export default function HomeStackTaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id || typeof id !== "string") {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={id} />
    </RequireSignedIn>
  );
}
