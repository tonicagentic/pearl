import { Stack } from "expo-router";

import { SettingsModalChromeProvider } from "@/components/settings/settings-modal-chrome";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/**
 * Settings as a root fullScreenModal: custom circular X / back chrome sits
 * above the stack so nested pages keep the same header host.
 */
export default function SettingsStackLayout() {
  const backgroundColor = usePearlScreenBackground();

  return (
    <SettingsModalChromeProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor },
          animation: "slide_from_right",
        }}
      >
        <Stack.Screen name="index" options={{ title: "Settings" }} />
        <Stack.Screen name="account" options={{ title: "Account" }} />
        <Stack.Screen name="appearance" options={{ title: "Appearance" }} />
        <Stack.Screen name="identity" options={{ title: "Identity" }} />
        <Stack.Screen name="memory" options={{ title: "Memory" }} />
        <Stack.Screen name="capabilities" options={{ title: "Capabilities" }} />
        <Stack.Screen name="skills" options={{ title: "Skills" }} />
        <Stack.Screen name="plugins/index" options={{ title: "Connections" }} />
        <Stack.Screen name="plugins/[id]" options={{ title: "Connection" }} />
        <Stack.Screen name="email" options={{ title: "Email" }} />
        <Stack.Screen name="calendar" options={{ title: "Calendar" }} />
        <Stack.Screen name="reminders" options={{ title: "Apple Reminders" }} />
        <Stack.Screen name="contacts" options={{ title: "Apple Contacts" }} />
        <Stack.Screen name="models" options={{ title: "Models" }} />
        <Stack.Screen name="computer-use" options={{ title: "Computer Use" }} />
        {/* Saved site logins live inside Computer Use. */}
        <Stack.Screen name="usage" options={{ title: "Usage" }} />
        <Stack.Screen name="activity" options={{ title: "Activity" }} />
        <Stack.Screen name="billing" options={{ title: "Billing" }} />
        <Stack.Screen name="about" options={{ title: "About" }} />
        <Stack.Screen
          name="connected-agents"
          options={{ title: "Connected agents" }}
        />
        <Stack.Screen name="self-host" options={{ title: "Self-host" }} />
        <Stack.Screen name="money/index" options={{ title: "Finances" }} />
        <Stack.Screen
          name="money/bank-feeds"
          options={{ title: "Connected banks" }}
        />
        <Stack.Screen name="money/books" options={{ title: "Books" }} />
        <Stack.Screen name="money/taxes" options={{ title: "Tax" }} />
        <Stack.Screen
          name="money/lifestyle"
          options={{ title: "Lifestyle" }}
        />
        <Stack.Screen
          name="money/chart-of-accounts"
          options={{ title: "Categories" }}
        />
        <Stack.Screen name="money/merchants" options={{ title: "Merchants" }} />
        <Stack.Screen
          name="money/bank-rules"
          options={{ title: "Bank rules" }}
        />
        <Stack.Screen name="money/tax" options={{ title: "Tax profile" }} />
        <Stack.Screen
          name="money/entities/index"
          options={{ title: "Entities" }}
        />
        <Stack.Screen
          name="money/entities/[id]"
          options={{ title: "Entity" }}
        />
        <Stack.Screen name="money/homes/index" options={{ title: "Homes" }} />
        <Stack.Screen name="money/homes/[id]" options={{ title: "Home" }} />
        <Stack.Screen
          name="money/vehicles/index"
          options={{ title: "Vehicles" }}
        />
        <Stack.Screen
          name="money/vehicles/[id]"
          options={{ title: "Vehicle" }}
        />
        <Stack.Screen name="money/insurance" options={{ title: "Insurance" }} />
        <Stack.Screen name="chat" options={{ title: "Chat" }} />
        <Stack.Screen name="answers" options={{ title: "Answers" }} />
        <Stack.Screen name="drafting" options={{ title: "Drafting" }} />
        <Stack.Screen name="research" options={{ title: "Research" }} />
        <Stack.Screen name="visualize" options={{ title: "Visualize" }} />
        <Stack.Screen name="design" options={{ title: "Design" }} />
        <Stack.Screen name="analysis" options={{ title: "Analysis" }} />
        <Stack.Screen name="storage" options={{ title: "Storage" }} />
        <Stack.Screen name="plan" options={{ title: "Plan" }} />
        <Stack.Screen name="shop" options={{ title: "Shop" }} />
      </Stack>
    </SettingsModalChromeProvider>
  );
}
