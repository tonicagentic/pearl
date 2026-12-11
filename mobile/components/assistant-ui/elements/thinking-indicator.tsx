import { View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { ThinkingStatesLabel, threadMeta, useMotion } from "./surfaces";

/** thinking-states: shimmer while held, swap with blur-rise on label change. */
export function ThinkingIndicator({
  label,
  elapsed,
  className,
}: {
  label: string;
  elapsed?: string;
  className?: string;
}) {
  const motion = useMotion();
  return (
    <Animated.View
      entering={motion ? FadeIn.duration(180) : undefined}
      exiting={motion ? FadeOut.duration(140) : undefined}
      accessibilityRole="text"
      accessibilityLabel={elapsed ? `${label}, ${elapsed}` : label}
      className={cn("flex-row items-baseline gap-1.5 py-0.5", className)}
    >
      <View className="min-h-[15px] min-w-0 flex-shrink justify-center overflow-visible">
        <ThinkingStatesLabel label={label} textClassName={threadMeta} />
      </View>
      {elapsed !== undefined ? (
        <Text variant="body" className={cn(threadMeta, "tabular-nums")}>
          {elapsed}
        </Text>
      ) : null}
    </Animated.View>
  );
}
