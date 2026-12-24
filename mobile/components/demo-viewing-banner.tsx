import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";

export function DemoViewingBanner() {
  const { demoViewing, returnFromDemoProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const [returning, setReturning] = useState(false);
  if (!demoViewing) return null;

  return (
    <View
      className="absolute left-3 right-3 z-50 flex-row items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 shadow-sm"
      style={{ top: insets.top + 6 }}
    >
      <Text
        variant="caption"
        className="min-w-0 flex-1 text-amber-950"
        numberOfLines={1}
      >
        Viewing {demoViewing.profile.displayName}
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={returning}
        onPress={() => {
          setReturning(true);
          void returnFromDemoProfile()
            .then(() => router.replace("/"))
            .catch((cause) => {
              setReturning(false);
              Alert.alert(
                "Couldn't return",
                cause instanceof Error ? cause.message : "Try again.",
              );
            });
        }}
      >
        <Text variant="caption" weight="semibold" className="text-amber-950">
          {returning ? "Returning…" : "Return to my account"}
        </Text>
      </Pressable>
    </View>
  );
}
