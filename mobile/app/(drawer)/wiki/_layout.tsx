import { Stack } from "expo-router";

import { DrawerScene } from "@/components/navigation/drawer-scene";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep Wiki list under detail pushes so native back works. */
export const unstable_settings = {
  anchor: "index",
};

export default function WikiStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <DrawerScene>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Wiki" }} />
        <Stack.Screen name="[id]" options={{ title: "Page" }} />
      </Stack>
    </DrawerScene>
  );
}
