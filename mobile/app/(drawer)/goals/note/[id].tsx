import { Redirect, useLocalSearchParams } from "expo-router";

import { NoteEditorScreen } from "@/components/notes/note-editor-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Native stack push from a goal detail on the Goals drawer stack. */
export default function GoalStackDocument() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!id || typeof id !== "string") {
    return <Redirect href="/goals" />;
  }

  return (
    <RequireSignedIn>
      <NoteEditorScreen noteId={id} />
    </RequireSignedIn>
  );
}
