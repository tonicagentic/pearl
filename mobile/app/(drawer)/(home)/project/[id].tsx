import { Redirect, useLocalSearchParams } from "expo-router";

import { ProjectDetailScreen } from "@/components/projects/project-detail-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/**
 * Project pushed on the home stack from Overview — native slide + system back
 * pops to Chat|Overview without a custom chevron.
 */
export default function HomeProjectDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = parseSingleParam(id);

  if (!projectId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <ProjectDetailScreen projectId={projectId} entryFrom="overview" />
    </RequireSignedIn>
  );
}
