import { Stack } from "expo-router";

import { DrawerScene } from "@/components/navigation/drawer-scene";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep Projects list under project detail pushes so native back works. */
export const unstable_settings = {
  anchor: "index",
};

export default function ProjectsStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <DrawerScene>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Projects" }} />
        <Stack.Screen name="[id]/index" options={{ title: "Project" }} />
        <Stack.Screen
          name="[id]/notes/[noteId]"
          options={{ title: "Document" }}
        />
        <Stack.Screen
          name="[id]/files/[artifactId]"
          options={{ title: "File" }}
        />
        <Stack.Screen
          name="[id]/tasks/[taskId]"
          options={{ title: "Task" }}
        />
      </Stack>
    </DrawerScene>
  );
}
