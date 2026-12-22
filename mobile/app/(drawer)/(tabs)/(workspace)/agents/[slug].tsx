import { Redirect, useLocalSearchParams } from "expo-router";

import { SpecialistSessionsScreen } from "@/components/home/specialist-sessions-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/** Specialist sessions on the drawer Agents stack — back pops to that list. */
export default function SpecialistSessionsRoute() {
  const { slug } = useLocalSearchParams<{ readonly slug: string }>();
  const key = parseSingleParam(slug);

  if (!key) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <SpecialistSessionsScreen slug={key} entryFrom="drawer" />
    </RequireSignedIn>
  );
}
