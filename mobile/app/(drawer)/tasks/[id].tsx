import { Redirect, useLocalSearchParams } from "expo-router";

import { TaskDetailScreen } from "@/components/tasks/task-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function TaskDetail() {
  const { id, returnTo: returnToRaw } = useLocalSearchParams<{
    id: string;
    returnTo?: string | string[];
  }>();
  const issueId = parseSingleParam(id);
  const returnTo = parseSingleParam(returnToRaw);

  if (!issueId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <TaskDetailScreen issueId={issueId} returnTo={returnTo} />
    </RequireSignedIn>
  );
}
