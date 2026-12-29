import { useNavigation } from "expo-router";
import { useLayoutEffect } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

import { UsageLimitCard } from "@/components/chat/usage-limit-card";
import { Text } from "@/components/ui/text";
import {
  USAGE_PACK_OFFERS,
  type UsageLimitPrompt,
} from "@/lib/billing/usage-limit-prompt";

const APPLE_PACKS: UsageLimitPrompt = {
  kind: "apple-packs",
  title: "You’ve used your included usage.",
  detail:
    "$10 of $10 this period. Resets Jan 1. Buy an App Store credit pack to keep chatting.",
  packs: USAGE_PACK_OFFERS,
};

/**
 * DEV-only ASC IAP review screenshot. Open via
 * `pearl://asc-iap` — no auth required.
 * Renders the same chat card the cap shows above the composer.
 */
export default function AscIapPreviewScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();

  useLayoutEffect(() => {
    Uniwind.setTheme("light");
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  return (
    <View className="bg-background flex-1" style={{ paddingTop: insets.top }}>
      <View className="flex-1 items-end px-4 pt-3">
        <View className="bg-secondary max-w-[82%] rounded-[18px] px-3.5 py-2.5">
          <Text variant="label">Can you keep going on the draft?</Text>
        </View>
      </View>
      <View style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
        <UsageLimitCard
          prompt={APPLE_PACKS}
          pending={null}
          error={null}
          onUpgrade={() => {}}
          onRaiseCap={() => {}}
          onBuyPack={() => {}}
          onEnableExtended={() => {}}
        />
        <View className="border-border bg-card mx-3 h-[52px] flex-row items-center gap-2 rounded-full border px-4">
          <Text variant="title" className="font-light">
            +
          </Text>
          <Text variant="label" tone="muted" className="flex-1">
            Ask Pearl
          </Text>
          <View className="bg-primary size-9 rounded-full" />
        </View>
      </View>
    </View>
  );
}
