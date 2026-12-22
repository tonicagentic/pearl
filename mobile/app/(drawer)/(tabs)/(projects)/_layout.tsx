import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

/** Keep Projects list under project detail pushes so native back works. */
export const unstable_settings = {
  anchor: "projects/index",
};

export default function ProjectsStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="projects/index" options={{ title: "Projects" }} />
      <Stack.Screen
        name="projects/[id]/index"
        options={{ title: "Project" }}
      />
      <Stack.Screen
        name="projects/[id]/notes/[noteId]"
        options={{ title: "Document" }}
      />
      <Stack.Screen
        name="projects/[id]/files/[artifactId]"
        options={{ title: "File" }}
      />
      <Stack.Screen
        name="projects/[id]/tasks/[taskId]"
        options={{ title: "Task" }}
      />
      <Stack.Screen name="project/[id]" options={{ title: "Project" }} />
    </Stack>
  );
}
