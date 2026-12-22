import { useLocalSearchParams } from "expo-router";

import { LibraryArtifactEditor } from "@/components/library/library-artifact-editor";
import { EmptyState } from "@/components/ui/empty-state";
import { StackScreen } from "@/components/ui/stack-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/components/library/library-format";

export default function LibraryFileRoute() {
  const params = useLocalSearchParams<{ pathname?: string | string[] }>();
  const pathname = parseSingleParam(params.pathname);

  if (!pathname) {
    return (
      <StackScreen>
        <EmptyState text="Missing file path." />
      </StackScreen>
    );
  }

  return (
    <RequireSignedIn>
      <LibraryArtifactEditor pathname={pathname} />
    </RequireSignedIn>
  );
}
