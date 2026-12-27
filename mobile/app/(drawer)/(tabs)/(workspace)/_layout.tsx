import type { ComponentProps, ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Redirect, Stack } from "expo-router";

import { homeTabBarHeight } from "@/components/home/home-tab-bar-layout";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import {
  usePearlScreenBackground,
  usePearlStackScreenOptions,
} from "@/src/navigation-theme";
import { PearlSensitiveMask } from "@/src/posthog-mask";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

export const unstable_settings = {
  anchor: "workspace",
};

const workspaceHubs = new Set([
  "library/index",
  "library/folder/[folder]",
  "wiki/index",
  "goals/index",
  "routines/index",
  "businesses/index",
  "finances/index",
]);

// The iOS bar overlays the screen, while Android lays out below its header.
// Bound the whole body so fixed filters and empty states fit just like lists.
function WorkspaceHubViewport({ children }: { readonly children: ReactNode }) {
  const headerHeight = useStableHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: headerHeight, paddingBottom: homeTabBarHeight(bottom) }}>
      {children}
    </View>
  );
}

// Keep the privacy boundary around each sensitive screen, not a second
// navigator. UIKit needs one navigation bar for the entire push/pop.
const workspaceScreenLayout: NonNullable<ComponentProps<typeof Stack>["screenLayout"]> =
  ({ route, children }) => {
    const finance = route.name.startsWith("finances/");
    if (finance && !FINANCES_ENABLED) return <Redirect href="/" />;
    const body = workspaceHubs.has(route.name) ? (
      <WorkspaceHubViewport>{children}</WorkspaceHubViewport>
    ) : (
      children
    );
    if (finance || route.name.startsWith("wiki/")) {
      return <PearlSensitiveMask>{body}</PearlSensitiveMask>;
    }
    return <>{body}</>;
  };

export default function WorkspaceStackLayout() {
  const screenOptions = usePearlStackScreenOptions();
  const backgroundColor = usePearlScreenBackground();

  return (
    <Stack screenOptions={screenOptions} screenLayout={workspaceScreenLayout}>
      <Stack.Screen name="workspace" options={{ title: "Workspace" }} />
      <Stack.Screen name="library/index" options={{ title: "Files" }} />
      <Stack.Screen name="library/folder/[folder]" options={{ title: "Files" }} />
      <Stack.Screen name="library/file" options={{ title: "File" }} />
      <Stack.Screen name="notes/index" options={{ headerShown: false }} />
      <Stack.Screen name="notes/[id]" options={{ title: "Document" }} />
      <Stack.Screen name="wiki/index" options={{ title: "Wiki" }} />
      <Stack.Screen name="wiki/[id]" options={{ title: "Page" }} />
      <Stack.Screen name="routines/index" options={{ title: "Routines" }} />
      <Stack.Screen name="routines/[id]" options={{ title: "Routines" }} />
      <Stack.Screen name="routines/task/[id]" options={{ title: "Task" }} />
      <Stack.Screen name="responsibilities/index" options={{ title: "Routines" }} />
      <Stack.Screen name="responsibilities/[id]" options={{ title: "Routines" }} />
      <Stack.Screen name="responsibilities/task/[id]" options={{ title: "Task" }} />
      <Stack.Screen name="businesses/index" options={{ title: "Businesses" }} />
      <Stack.Screen name="businesses/[id]" options={{ title: "Business" }} />
      <Stack.Screen name="finances/index" options={{ title: "Finances" }} />
      <Stack.Screen name="finances/spend" options={{ title: "Spending" }} />
      <Stack.Screen name="finances/bills" options={{ title: "Bills" }} />
      <Stack.Screen name="finances/reconcile" options={{ title: "Review & statements" }} />
      <Stack.Screen name="finances/transactions" options={{ title: "Transactions" }} />
      <Stack.Screen name="finances/categories/[id]" options={{ title: "Category" }} />
      <Stack.Screen name="finances/group" options={{ title: "Group" }} />
      <Stack.Screen name="finances/accounts" options={{ title: "Accounts" }} />
      <Stack.Screen name="finances/connections" options={{ title: "Connected banks" }} />
      <Stack.Screen name="finances/taxes" options={{ title: "Taxes" }} />
      <Stack.Screen name="history/index" options={{ title: "History" }} />
      <Stack.Screen name="agent-directory/index" options={{ title: "Templates" }} />
      <Stack.Screen name="agent-directory/[slug]" options={{ title: "Agent" }} />
      <Stack.Screen name="agents/index" options={{ title: "Agents" }} />
      <Stack.Screen name="agents/[slug]" options={{ title: "Specialist" }} />
      <Stack.Screen name="automations/index" options={{ title: "Scheduled Jobs" }} />
      <Stack.Screen
        name="automations/new"
        options={{ title: "New Scheduled Job", headerShown: false, presentation: "modal" }}
      />
      <Stack.Screen
        name="automations/edit"
        options={{ title: "Edit Scheduled Job", headerShown: false, presentation: "modal" }}
      />
      <Stack.Screen name="goals/index" options={{ title: "Goals" }} />
      <Stack.Screen
        name="goals/[id]"
        // The fixed title and tabs need to lay out below the native header.
        options={{
          title: "Goal",
          headerTransparent: false,
          headerStyle: { backgroundColor },
        }}
      />
      <Stack.Screen name="tasks/[id]" options={{ title: "Task" }} />
      <Stack.Screen name="goals/task/[id]" options={{ title: "Task" }} />
      <Stack.Screen
        name="goals/note/[id]"
        options={{ title: "Document" }}
      />
      <Stack.Screen name="goal/[id]" options={{ title: "Goal" }} />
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
      <Stack.Screen name="more/library" options={{ title: "Files" }} />
      <Stack.Screen name="more/wiki" options={{ title: "Wiki" }} />
      <Stack.Screen
        name="more/responsibilities/index"
        options={{ title: "Routines" }}
      />
      <Stack.Screen
        name="more/responsibilities/[id]"
        options={{ title: "Routines" }}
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
        options={{ title: "Bills" }}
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
  );
}
