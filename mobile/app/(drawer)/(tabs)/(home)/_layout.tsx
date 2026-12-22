import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";
import { PearlSensitiveMask } from "@/src/posthog-mask";

/** Keep home under /chat pushes so native back morphs to the menu. */
export const unstable_settings = {
  anchor: "index",
};

export default function HomeStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <PearlSensitiveMask>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen
          name="index"
          options={{ title: "", gestureEnabled: false }}
        />
        <Stack.Screen name="chat" options={{ title: "Chat" }} />
        <Stack.Screen name="task/[id]" options={{ title: "Task" }} />
      </Stack>
    </PearlSensitiveMask>
  );
}
