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
 * Compose dismiss control: mounts as plus, then springs 45° into an X so the
 * handoff from the native + menu reads as one continuous button.
 * Pair with `hidesSharedBackground` on `Stack.Toolbar.View` for a true circle.
 */
export function HomeOverviewTrailingButton({
  onDismissPress,
}: {
  readonly onDismissPress: () => void;
}) {
  const rotation = useSharedValue(0);

  useEffect(() => {
    rotation.value = withSpring(45, ROTATE_SPRING);
  }, [rotation]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <DrawerGlassButton
      accessibilityLabel="Close composer"
      onPress={onDismissPress}
    >
      <Animated.View style={[styles.iconWrap, iconStyle]}>
        <Icon as={PlusIcon} className="size-5 text-foreground" />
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
