import { Stack } from "expo-router";

import { usePearlStackScreenOptions } from "@/src/navigation-theme";

export const unstable_settings = {
  anchor: "workspace",
};

export default function WorkspaceStackLayout() {
  const screenOptions = usePearlStackScreenOptions();

  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen
        name="workspace"
        options={{ title: "Workspace" }}
      />
      {/* These destinations have their own native stack and toolbar. */}
      <Stack.Screen name="agent-directory" options={{ headerShown: false }} />
      <Stack.Screen name="agents" options={{ headerShown: false }} />
      <Stack.Screen name="automations" options={{ headerShown: false }} />
      <Stack.Screen name="finances" options={{ headerShown: false }} />
      <Stack.Screen name="history" options={{ headerShown: false }} />
      <Stack.Screen name="library" options={{ headerShown: false }} />
      <Stack.Screen name="notes" options={{ headerShown: false }} />
      <Stack.Screen name="responsibilities" options={{ headerShown: false }} />
      <Stack.Screen name="wiki" options={{ headerShown: false }} />
      <Stack.Screen name="goals/index" options={{ title: "Goals" }} />
      <Stack.Screen name="goals/[id]" options={{ title: "Goal" }} />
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
  );
}
