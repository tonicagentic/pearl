import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { PlusIcon } from "lucide-react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { DrawerGlassButton } from "@/components/navigation/drawer-glass-button";
import { Icon } from "@/components/ui/icon";

const ROTATE_SPRING = {
  damping: 20,
  stiffness: 280,
  mass: 0.45,
} as const;

/**
 * Empty-home create / dismiss: one circular control that rotates plus ↔ X
 * in place (no Toolbar.Menu swap). Pair with `hidesSharedBackground` on
 * `Stack.Toolbar.View` for a true circle.
 */
export function HomeOverviewTrailingButton({
  composing,
  onCreatePress,
  onDismissPress,
}: {
  readonly composing: boolean;
  readonly onCreatePress: () => void;
  readonly onDismissPress: () => void;
}) {
  const rotation = useSharedValue(composing ? 45 : 0);

  useEffect(() => {
    rotation.value = withSpring(composing ? 45 : 0, ROTATE_SPRING);
  }, [composing, rotation]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <DrawerGlassButton
      accessibilityLabel={composing ? "Close composer" : "New"}
      onPress={composing ? onDismissPress : onCreatePress}
    >
      <Animated.View style={[styles.iconWrap, iconStyle]}>
        <Icon as={PlusIcon} className="size-[18px] text-foreground" />
      </Animated.View>
    </DrawerGlassButton>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
});
