import { Redirect, useLocalSearchParams } from "expo-router";

import { FileEditorScreen } from "@/components/projects/file-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

export default function ProjectFileRoute() {
  const { id, artifactId } = useLocalSearchParams<{
    id: string;
    artifactId: string;
  }>();
  const projectId = parseSingleParam(id);
  const fileId = parseSingleParam(artifactId);
  if (!projectId || !fileId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <FileEditorScreen artifactId={fileId} projectId={projectId} />
    </RequireSignedIn>
  );
}
