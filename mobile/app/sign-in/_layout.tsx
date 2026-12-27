import { Stack } from "expo-router";

import {
  usePearlScreenBackground,
  usePearlStackScreenOptions,
} from "@/src/navigation-theme";
import { PearlSensitiveMask } from "@/src/posthog-mask";

/** Keep the methods screen under `/sign-in/email` so native back works. */
export const unstable_settings = {
  anchor: "index",
};

/**
 * Auth gate stack — index is the methods screen; email pushes with the
 * platform’s default native slide and shows the native back button.
 */
export default function SignInLayout() {
  const backgroundColor = usePearlScreenBackground();
  const screenOptions = usePearlStackScreenOptions();

  return (
    <PearlSensitiveMask>
    <Stack
      screenOptions={{
        ...screenOptions,
        headerShown: false,
        contentStyle: { backgroundColor },
        animation: "slide_from_right",
        gestureEnabled: true,
      }}
    >
      <Stack.Screen
        name="index"
        options={{ animation: "none", title: "Sign in" }}
      />
      <Stack.Screen name="email" options={{ headerShown: true, title: "" }} />
    </Stack>
    </PearlSensitiveMask>
  );
}
