import { Redirect, useLocalSearchParams } from "expo-router";

import { NoteEditorScreen } from "@/components/notes/note-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Native stack push from a goal/project opened on the home overview stack. */
export default function HomeStackDocument() {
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
