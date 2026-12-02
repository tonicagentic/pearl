import { Redirect } from "expo-router";

import { EmailScreen } from "@/components/settings/email-screen";
import { GMAIL_ENABLED } from "@/src/feature-flags";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Email accounts settings route; requires the auth gate. */
export default function EmailRoute() {
  if (!GMAIL_ENABLED) {
    return <Redirect href="/settings" />;
  }
  return (
    <RequireSignedIn>
      <EmailScreen />
    </RequireSignedIn>
  );
}
