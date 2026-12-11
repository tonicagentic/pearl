import { Redirect, useLocalSearchParams } from "expo-router";

import { ProjectDetailScreen } from "@/components/projects/project-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseEntryFrom, parseSingleParam } from "@/src/route-params";

export default function ProjectDetail() {
  const { id, from } = useLocalSearchParams<{
    id: string;
    from?: string | string[];
  }>();
  const projectId = parseSingleParam(id);

  if (!projectId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <ProjectDetailScreen
        projectId={projectId}
        entryFrom={parseEntryFrom(from)}
      />
    </RequireSignedIn>
  );
}
