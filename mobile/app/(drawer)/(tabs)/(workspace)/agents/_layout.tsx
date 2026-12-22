import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "index",
};

export default function AgentsStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Agents" }} />
        <Stack.Screen name="[slug]" options={{ title: "Specialist" }} />
    </Stack>
  );
}
