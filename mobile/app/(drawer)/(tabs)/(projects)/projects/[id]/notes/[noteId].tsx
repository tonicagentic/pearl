import { Redirect, useLocalSearchParams } from "expo-router";

/** Compatibility alias for the canonical note route. */
export default function LegacyProjectNoteRoute() {
  const { noteId, ...query } = useLocalSearchParams();
  return (
    <Redirect
      href={{
        pathname: "/notes/[id]",
        params: { ...query, id: noteId },
      }}
    />
  );
}
