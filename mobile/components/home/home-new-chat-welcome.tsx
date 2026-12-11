import { useMemo, useSyncExternalStore } from "react";
import { Pressable, useColorScheme, View } from "react-native";
import { EyeOffIcon } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import {
  getEphemeralMode,
  subscribeEphemeralMode,
  toggleEphemeralMode,
} from "@/src/ephemeral-mode";
import {
  firstNameFrom,
  overviewDateLabel,
  overviewGreeting,
} from "@/src/overview-ui";
import { cn } from "@/lib/utils";

/** Empty-home New chat: centered greeting above the composer. */
export function NewChatWelcome({
  bottomInset = 0,
}: {
  /** Shift the optical center up so the greeting clears the composer and tabs. */
  readonly bottomInset?: number;
} = {}) {
  const { viewerName } = useAuth();
  const dark = useColorScheme() === "dark";
  const ephemeral = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );
  const clock = useMemo(() => new Date(), []);
  const greeting = overviewGreeting(clock, firstNameFrom(viewerName));
  const dateLabel = overviewDateLabel(clock);

  return (
    <View
      className="flex-1 items-center justify-center px-8"
      style={{ paddingBottom: bottomInset }}
    >
      <Text variant="title" weight="regular" className="text-center">
        {greeting}
      </Text>
      <Text
        variant="title"
        weight="regular"
        tone="muted"
        className="mt-2 text-center"
        style={dark ? { color: "#B4B4B4" } : undefined}
      >
        {dateLabel}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: ephemeral }}
        accessibilityLabel={
          ephemeral
            ? "Temporary chat on — not saved to history or memory"
            : "Enable temporary chat"
        }
        onPress={toggleEphemeralMode}
        className={cn(
          "mt-5 flex-row items-center gap-1.5 rounded-full border px-3.5 py-1.5 active:opacity-70",
          ephemeral
            ? "border-foreground bg-foreground"
            : "border-border/60 bg-card",
        )}
      >
        <Icon
          as={EyeOffIcon}
          size={14}
          className={
            ephemeral ? "text-background" : "text-muted-foreground"
          }
        />
        <Text
          variant="caption"
          weight="medium"
          className={
            ephemeral ? "text-background" : "text-muted-foreground"
          }
        >
          {ephemeral
            ? "Temporary chat · Not saved"
            : "Temporary chat"}
        </Text>
      </Pressable>
    </View>
  );
}
