import { View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";

/** Space the chat list should leave so rows clear this docked card. */
export const SIGN_IN_CARD_CLEARANCE = 280;

/**
 * Replaces Ask Pearl once a guest already has a saved thread.
 * Same shape as a setup card: mark, title, short line, Continue.
 */
export function SignInForNewChatCard() {
  const insets = useSafeAreaInsets();
  const restingPad = Math.max(insets.bottom, 12) + 4;

  return (
    <View pointerEvents="box-none" className="absolute inset-0 z-20">
      <View className="absolute inset-x-4" style={{ bottom: restingPad }}>
        <Card className="rounded-[22px] p-4 shadow-lg" style={{ elevation: 8 }}>
          <View className="size-7 rounded-full border-[3.5px] border-foreground" />
          <Text variant="label" weight="semibold" className="mt-3">
            Sign in to chat more
          </Text>
          <Text variant="body" tone="muted" className="mt-1">
            This conversation is saved. Sign in to start another.
          </Text>
          <Button
            label="Continue"
            accessibilityLabel="Continue to sign in"
            className="mt-4 min-h-12"
            onPress={() => router.push("/sign-in")}
          />
        </Card>
      </View>
    </View>
  );
}
