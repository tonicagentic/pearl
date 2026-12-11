import { Redirect, useLocalSearchParams } from "expo-router";

import { WikiEditorScreen } from "@/components/wiki/wiki-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Wiki page editor route. */
export default function WikiPageRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageId = parseSingleParam(id);
  if (!pageId) {
    return <Redirect href="/wiki" />;
  }

  return (
    <RequireSignedIn>
      <WikiEditorScreen pageId={pageId} />
    </RequireSignedIn>
  );
}
