import { Redirect, useLocalSearchParams } from "expo-router";

import { WikiEditorScreen } from "@/components/wiki/wiki-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Wiki page editor route. */
export default function WikiPageRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageId = typeof id === "string" ? id : Array.isArray(id) ? id[0] : null;
  if (!pageId) {
    return <Redirect href="/wiki" />;
  }

  return (
    <RequireSignedIn>
      <WikiEditorScreen pageId={pageId} />
    </RequireSignedIn>
  );
}
