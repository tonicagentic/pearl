import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "index",
};

export default function NotesStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="[id]" options={{ title: "Document" }} />
    </Stack>
  );
}
