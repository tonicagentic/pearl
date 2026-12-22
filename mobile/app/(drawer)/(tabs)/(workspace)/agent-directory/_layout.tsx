import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep Directory list under template detail pushes so native back works. */
export const unstable_settings = {
  anchor: "index",
};

export default function AgentDirectoryStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Directory" }} />
        <Stack.Screen name="[slug]" options={{ title: "Agent" }} />
    </Stack>
  );
}
