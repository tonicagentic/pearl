import { Redirect, useLocalSearchParams } from "expo-router";

import { SpecialistSessionsScreen } from "@/components/home/specialist-sessions-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { parseSingleParam } from "@/src/route-params";

/**
 * Specialist sessions pushed on the home stack from the Agents tab — native
 * slide and system back pop to that tab.
 */
export default function HomeSpecialistSessions() {
  const { slug } = useLocalSearchParams<{ readonly slug: string }>();
  const key = parseSingleParam(slug);

  if (!key) {
    return <Redirect href="/" />;
  }

  return (
    <RequireSignedIn>
      <SpecialistSessionsScreen slug={key} entryFrom="overview" />
    </RequireSignedIn>
  );
}
