import { Stack } from "expo-router";

import { OnboardingScreen } from "@/components/onboarding/onboarding-screen";
import { ObserveInteractiveMarker } from "@/src/observe";

export default function OnboardingRoute() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <OnboardingScreen />
      <ObserveInteractiveMarker />
    </>
  );
}
