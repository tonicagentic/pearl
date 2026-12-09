import { useLocalSearchParams } from "expo-router";

import { SpecialistSessionsScreen } from "@/components/home/specialist-sessions-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Specialist sessions on the drawer Agents stack — back pops to that list. */
export default function SpecialistSessionsRoute() {
  const { slug } = useLocalSearchParams<{ readonly slug: string }>();
  const key =
    typeof slug === "string" ? slug : Array.isArray(slug) ? slug[0] : "";

  if (!key) return null;

  return (
    <RequireSignedIn>
      <SpecialistSessionsScreen slug={key} entryFrom="drawer" />
    </RequireSignedIn>
  );
}
