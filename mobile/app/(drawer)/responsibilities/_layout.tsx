import { Stack } from "expo-router";

import { DrawerScene } from "@/components/navigation/drawer-scene";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep the area list under detail pushes so native back works. */
export const unstable_settings = {
  anchor: "index",
};

export default function ResponsibilitiesStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <DrawerScene>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Responsibilities" }} />
        <Stack.Screen name="[id]" options={{ title: "Responsibilities" }} />
        <Stack.Screen name="task/[id]" options={{ title: "Task" }} />
      </Stack>
    </DrawerScene>
  );
}
