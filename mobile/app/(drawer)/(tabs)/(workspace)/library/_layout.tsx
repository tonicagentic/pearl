import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep Library list under detail pushes so native back works. */
export const unstable_settings = {
  anchor: "index",
};

export default function LibraryStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Library" }} />
        <Stack.Screen name="file" options={{ title: "File" }} />
    </Stack>
  );
}
