import { useMemo } from "react";
import { useColorScheme, View } from "react-native";

import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import {
  firstNameFrom,
  overviewDateLabel,
  overviewGreeting,
} from "@/src/overview-ui";

/** Empty-home New chat: centered greeting above the composer. */
export function NewChatWelcome({
  bottomInset = 0,
}: {
  /** Shift the optical center up so the greeting clears the composer and tabs. */
  readonly bottomInset?: number;
} = {}) {
  const { viewerName } = useAuth();
  const dark = useColorScheme() === "dark";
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
    </View>
  );
}
