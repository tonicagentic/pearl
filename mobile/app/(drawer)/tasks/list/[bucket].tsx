import { useLocalSearchParams } from "expo-router";

import { TaskListScreen } from "@/components/tasks/task-list-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function TaskSmartListRoute() {
  const params = useLocalSearchParams<{
    readonly bucket?: string;
    readonly areaRoot?: string;
    readonly areaName?: string;
  }>();
  const bucket = parseSingleParam(params.bucket) ?? "inbox";
  const areaRootName = parseSingleParam(params.areaRoot);
  const defaultAreaName = parseSingleParam(params.areaName);

  return (
    <RequireSignedIn>
      <TaskListScreen
        bucketParam={bucket}
        areaRootName={areaRootName}
        defaultAreaName={defaultAreaName}
      />
    </RequireSignedIn>
  );
}
