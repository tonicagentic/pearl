import { Redirect, useLocalSearchParams } from "expo-router";

import { NoteEditorScreen } from "@/components/notes/note-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Canonical note editor for hub and project-filed notes. */
export default function NoteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const noteId = parseSingleParam(id);
  if (!noteId) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <NoteEditorScreen noteId={noteId} />
    </RequireSignedIn>
  );
}
