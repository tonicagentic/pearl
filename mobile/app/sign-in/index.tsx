import { router, Stack } from "expo-router";
import { ObserveInteractiveMarker } from "@/src/observe";

import { SignInScreen } from "@/components/auth/sign-in-screen";
import { useAuth } from "@/src/auth";
import { tabOwnedHref } from "@/src/tab-owned-href";

/**
 * Signed-out entry: capable-line reveal → full-bleed video + continue methods.
 * Continue with Email stays on this screen (video + keyboard); `/sign-in/email`
 * remains for deep links. Guests / signup sheet skip the reveal.
 */
export default function SignInGateRoute() {
  const { isAnonymous, restoring } = useAuth();

  // Stay mounted (and reachable) during session restore so Stack always has
  // an unprotected route, but don't flash auth chrome over a returning session.
  if (restoring) {
    return <Stack.Screen options={{ headerShown: false }} />;
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SignInScreen
        variant="gate"
        skipIntro={isAnonymous}
        onBack={
          isAnonymous
            ? () => {
                // Opening sign-in from home does not always leave a back
                // entry, so return to home directly.
                if (router.canGoBack()) {
                  router.back();
                  return;
                }
                router.replace(tabOwnedHref("/") as never);
              }
            : undefined
        }
      />
      <ObserveInteractiveMarker />
    </>
  );
}
