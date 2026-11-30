import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** Destructive “Tap to retry” banner for failed hub loads. */
export function RetryBanner({
  message,
  onPress,
  className,
}: {
  readonly message: string;
  readonly onPress: () => void;
  readonly className?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className={cn("rounded-2xl bg-destructive/10 px-4 py-3", className)}
      onPress={onPress}
    >
      <Text variant="secondary" tone="destructive">
        {message}
      </Text>
      <Text variant="caption" tone="destructive" className="mt-1">
        Tap to retry
      </Text>
    </Pressable>
  );
}
