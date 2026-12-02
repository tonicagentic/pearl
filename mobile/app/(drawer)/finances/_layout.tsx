import { Redirect, Stack } from "expo-router";

import { DrawerScene } from "@/components/navigation/drawer-scene";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "index",
};

export default function FinancesStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  if (!FINANCES_ENABLED) {
    return <Redirect href="/" />;
  }

  return (
    <DrawerScene>
      <Stack screenOptions={screenOptions}>
        <Stack.Screen name="index" options={{ title: "Finances" }} />
        <Stack.Screen name="transactions" options={{ title: "Accounts" }} />
        <Stack.Screen name="categories/[id]" options={{ title: "Category" }} />
        <Stack.Screen name="group" options={{ title: "Group" }} />
        <Stack.Screen name="accounts" options={{ title: "Accounts" }} />
      </Stack>
    </DrawerScene>
  );
}
