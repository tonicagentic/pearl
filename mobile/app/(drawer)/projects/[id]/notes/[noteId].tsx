import { Redirect, useLocalSearchParams } from "expo-router";

import { NoteEditorScreen } from "@/components/notes/note-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Project hub deep link — same editor as /notes/[id]. */
export default function ProjectNoteRoute() {
  const { noteId } = useLocalSearchParams<{
    id: string;
    noteId: string;
  }>();
  const id = parseSingleParam(noteId);
  if (!id) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <NoteEditorScreen noteId={id} />
    </RequireSignedIn>
  );
}
