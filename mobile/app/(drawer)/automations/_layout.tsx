import { Stack } from "expo-router";

import { DrawerScene } from "@/components/navigation/drawer-scene";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "index",
};

export default function AutomationsStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <DrawerScene>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Scheduled Jobs" }} />
        <Stack.Screen
          name="new"
          options={{
            title: "New Scheduled Job",
            headerShown: false,
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="edit"
          options={{
            title: "Edit Scheduled Job",
            headerShown: false,
            presentation: "modal",
          }}
        />
      </Stack>
    </DrawerScene>
  );
}
