import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "feed",
};

export default function FeedStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="feed" options={{ title: "Feed" }} />
    </Stack>
  );
}
