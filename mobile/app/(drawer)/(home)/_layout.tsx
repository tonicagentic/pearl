import { Stack } from "expo-router";

import { DrawerOpenSync } from "@/components/navigation/drawer-context";
import { DrawerScene } from "@/components/navigation/drawer-scene";
import { usePearlStackScreenOptions } from "@/src/navigation-theme";
import { PearlSensitiveMask } from "@/src/posthog-mask";

/** Keep home under /chat pushes so native back morphs to the menu. */
export const unstable_settings = {
  anchor: "index",
};

/**
 * Home stack inside the drawer: Chat|Track plus pushed /chat for guest /
 * history threads (including custom agents).
 * Do not set headerTransparent / headerStyle on iOS — that opts out of glass.
 */
export default function HomeStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <PearlSensitiveMask>
    <DrawerScene>
      <DrawerOpenSync />
      <Stack screenOptions={screenOptions}>
        <Stack.Screen
          name="index"
          options={{ title: "", gestureEnabled: false }}
        />
        <Stack.Screen name="chat" options={{ title: "Chat" }} />
        <Stack.Screen
          name="project/[id]"
          options={{ title: "Project" }}
        />
        <Stack.Screen name="goal/[id]" options={{ title: "Goal" }} />
        <Stack.Screen name="task/[id]" options={{ title: "Task" }} />
        <Stack.Screen name="note/[id]" options={{ title: "Document" }} />
        <Stack.Screen
          name="specialist/[slug]"
          options={{ title: "Specialist" }}
        />
        <Stack.Screen
          name="scheduled-jobs/index"
          options={{ title: "Scheduled Jobs" }}
        />
        <Stack.Screen
          name="scheduled-jobs/new"
          options={{
            title: "New Scheduled Job",
            headerShown: false,
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="scheduled-jobs/edit"
          options={{
            title: "Edit Scheduled Job",
            headerShown: false,
            presentation: "modal",
          }}
        />
        <Stack.Screen name="more/projects" options={{ title: "Projects" }} />
        <Stack.Screen name="more/library" options={{ title: "Library" }} />
        <Stack.Screen name="more/wiki" options={{ title: "Wiki" }} />
        <Stack.Screen
          name="more/responsibilities/index"
          options={{ title: "Responsibilities" }}
        />
        <Stack.Screen
          name="more/responsibilities/[id]"
          options={{ title: "Responsibilities" }}
        />
        <Stack.Screen
          name="more/finances/index"
          options={{ title: "Finances" }}
        />
        <Stack.Screen
          name="more/finances/spend"
          options={{ title: "Spending" }}
        />
        <Stack.Screen
          name="more/finances/bills"
          options={{ title: "Bills & Plan" }}
        />
        <Stack.Screen
          name="more/finances/accounts"
          options={{ title: "Accounts" }}
        />
        <Stack.Screen
          name="more/finances/transactions"
          options={{ title: "Transactions" }}
        />
        <Stack.Screen
          name="more/finances/reconcile"
          options={{ title: "Reconcile" }}
        />
      </Stack>
    </DrawerScene>
    </PearlSensitiveMask>
  );
}
