import { Redirect, useLocalSearchParams } from "expo-router";

import { NoteEditorScreen } from "@/components/notes/note-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Native stack push from a goal/project opened on the home overview stack. */
export default function HomeStackDocument() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id || typeof id !== "string") {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <NoteEditorScreen noteId={id} />
    </RequireSignedIn>
  );
}
