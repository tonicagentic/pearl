import { Redirect } from "expo-router";

/** Documents list lives in Library; keep /notes/[id] for the editor. */
export default function NotesIndexRedirect() {
  return <Redirect href="/library?kind=notes" />;
}
