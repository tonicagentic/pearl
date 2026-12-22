import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";

const ACTION_WIDTH = 80;

/** Android swipe-to-reveal delete; tap Delete runs the same confirm flow as iOS. */
export function SwipeToDeleteRow({
  children,
  disabled,
  onDelete,
}: {
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly onDelete: () => void;
}) {
  const destructive = useCSSVariable("--color-destructive") as string | undefined;

  return (
    <ReanimatedSwipeable
      enabled={!disabled}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete"
          onPress={onDelete}
          className="min-h-16 items-center justify-center"
          style={{
            width: ACTION_WIDTH,
            backgroundColor: destructive ?? "#FF3B30",
          }}
        >
          <Text variant="caption" className="font-medium text-white">
            Delete
          </Text>
        </Pressable>
      )}
    >
      <View>{children}</View>
    </ReanimatedSwipeable>
  );
}