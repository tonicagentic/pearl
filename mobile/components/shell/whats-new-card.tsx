import { useCallback, useEffect, useState } from "react";
import { Image, Modal, Pressable, View } from "react-native";
import * as SecureStore from "expo-secure-store";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { openWebUrl } from "@/src/open-web-url";
import { shouldShowWhatsNew, WHATS_NEW } from "@/src/whats-new";

const SEEN_KEY = "pearl.whatsNewSeen";
const LIGHT_ICON = require("../../assets/splash-icon.png");

/** One card after an Expo update applies. Close and the changelog button both mark it seen. */
export function WhatsNewCard({ enabled }: { readonly enabled: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void SecureStore.getItemAsync(SEEN_KEY)
      .then((seen) => {
        if (!cancelled && shouldShowWhatsNew(seen)) setOpen(true);
      })
      .catch(() => {
        if (!cancelled && shouldShowWhatsNew(null)) setOpen(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const dismiss = useCallback(() => {
    setOpen(false);
    void SecureStore.setItemAsync(SEEN_KEY, WHATS_NEW.id).catch(() => {});
  }, []);

  return (
    <Modal animationType="fade" transparent visible={open} onRequestClose={dismiss}>
      <View className="flex-1 items-center justify-center bg-black/40 px-6">
        <View className="w-full max-w-sm gap-4 rounded-2xl bg-card p-5">
          <View className="flex-row items-start justify-between gap-3">
            <Text variant="title" weight="medium">
              {WHATS_NEW.title}
            </Text>
            <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={dismiss}>
              <Text variant="secondary">Close</Text>
            </Pressable>
          </View>
          <View className="items-center rounded-xl bg-muted py-6">
            <Image source={LIGHT_ICON} style={{ width: 72, height: 72 }} resizeMode="contain" />
          </View>
          <Text variant="secondary">{WHATS_NEW.body}</Text>
          <Button
            label={WHATS_NEW.buttonLabel}
            onPress={() => {
              dismiss();
              openWebUrl(WHATS_NEW.changelogUrl);
            }}
          />
        </View>
      </View>
    </Modal>
  );
}
