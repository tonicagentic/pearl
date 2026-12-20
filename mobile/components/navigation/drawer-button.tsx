import { useEffect, useSyncExternalStore } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import {
  collapseSuggestionDeck,
  getSuggestionDeckExpanded,
  subscribeSuggestionDeckChrome,
} from "@/components/home/suggestion-deck-chrome";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { DrawerMenuIcon, XIcon } from "@/components/ui/icons";
import { Icon } from "@/components/ui/icon";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { usePearlDrawer } from "@/components/navigation/drawer-context";
import {
  usePearlCardBackground,
  usePearlForeground,
} from "@/src/navigation-theme";

/** Hit target + disc diameter — keep width === height for a true circle. */
export const DRAWER_BUTTON_SIZE = 44;

const MORPH_SPRING = {
  damping: 26,
  stiffness: 220,
  mass: 0.85,
} as const;

// Native iOS toolbar (Stack.Toolbar.Button) press feel: the liquid-glass
// disc grows on touch-down and springs back with a slight overshoot on
// release — it never dims. Custom toolbar-view buttons must fake this.
const PRESS_IN_SPRING = {
  damping: 20,
  stiffness: 420,
  mass: 0.7,
} as const;
const PRESS_OUT_SPRING = {
  damping: 13,
  stiffness: 320,
  mass: 0.7,
} as const;
const PRESS_GROW = 1.12;

// Native toolbar buttons need an image source. These masks use DrawerMenu[24].
export const DRAWER_TOOLBAR_ICON: ImageSourcePropType = require("../../assets/drawer-menu.png");

function drawerButtonShellStyle(variant: "disc" | "bare", backgroundColor: string) {
  const bare = variant === "bare";
  if (bare) {
    return {
      width: DRAWER_BUTTON_SIZE,
      height: DRAWER_BUTTON_SIZE,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    };
  }
  return {
    width: DRAWER_BUTTON_SIZE,
    height: DRAWER_BUTTON_SIZE,
    aspectRatio: 1,
    borderRadius: DRAWER_BUTTON_SIZE / 2,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor,
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  };
}

/**
 * Menu handle: two bars (top slightly longer).
 * - `disc` (default): ChatGPT-style soft circle + shadow (Android / opaque headers).
 * - `bare`: own liquid-glass disc (iOS toolbar custom view; native shared bg off).
 */
export function DrawerButton({
  onPress,
  accessibilityLabel = "Open menu",
  style,
  variant = "disc",
}: {
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly variant?: "disc" | "bare";
}) {
  const lineColor = usePearlForeground();
  const backgroundColor = usePearlCardBackground();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={[drawerButtonShellStyle(variant, backgroundColor), style]}
    >
      <DrawerMenuIcon
        color={lineColor}
        size={24}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

/**
 * Drawer menu control that morphs into a close affordance while suggestion
 * samples are expanded on chat empty state.
 */
export function MorphingDrawerLeadingButton({
  variant = "disc",
  style,
}: {
  readonly variant?: "disc" | "bare";
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { openDrawer } = usePearlDrawer();
  const lineColor = usePearlForeground();
  const backgroundColor = usePearlCardBackground();
  const motion = useMotion();
  const pressed = useSharedValue(0);
  const samplesOpen = useSyncExternalStore(
    subscribeSuggestionDeckChrome,
    getSuggestionDeckExpanded,
    () => false,
  );
  const morph = useSharedValue(samplesOpen ? 1 : 0);

  useEffect(() => {
    const target = samplesOpen ? 1 : 0;
    if (!motion) {
      morph.value = target;
      return;
    }
    morph.value = withSpring(target, MORPH_SPRING);
  }, [motion, morph, samplesOpen]);

  const menuStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morph.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(morph.value, [0, 1], [1, 0.78], Extrapolation.CLAMP),
      },
      {
        rotate: `${interpolate(morph.value, [0, 1], [0, -90], Extrapolation.CLAMP)}deg`,
      },
    ],
  }));

  const closeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(morph.value, [0.35, 0.85], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        scale: interpolate(morph.value, [0, 1], [0.78, 1], Extrapolation.CLAMP),
      },
    ],
  }));

  // Match the native toolbar button on the trailing side: grow the
  // glass disc on press-in, spring back (slight overshoot) on release.
  const pressStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(
          pressed.value,
          [0, 1],
          [1, PRESS_GROW],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const onPressIn = () => {
    if (motion) pressed.set(withSpring(1, PRESS_IN_SPRING));
  };
  const onPressOut = () => {
    if (motion) pressed.set(withSpring(0, PRESS_OUT_SPRING));
  };

  const onPress = () => {
    if (samplesOpen) {
      collapseSuggestionDeck();
      return;
    }
    openDrawer();
  };

  const label = samplesOpen ? "Close suggestions" : "Open menu";
  const glyphs = (
    <View style={styles.glyphSlot}>
      <Animated.View style={[StyleSheet.absoluteFill, menuStyle]}>
        <View style={styles.glyphCenter}>
          <DrawerMenuIcon
            color={lineColor}
            size={24}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        </View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, closeStyle]}>
        <View style={styles.glyphCenter}>
          <Icon as={XIcon} size={18} className="text-foreground" />
        </View>
      </Animated.View>
    </View>
  );

  const glassDisc = (
    <LiquidGlassShell
      interactive
      fallbackColor={backgroundColor}
      style={styles.glassDisc}
      contentStyle={styles.glassContent}
    >
      {glyphs}
    </LiquidGlassShell>
  );

  if (variant === "bare") {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={8}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        testID={samplesOpen ? "suggestion-close" : undefined}
        style={[styles.hit, style]}
      >
        <Animated.View style={pressStyle}>{glassDisc}</Animated.View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      testID={samplesOpen ? "suggestion-close" : undefined}
      style={[drawerButtonShellStyle(variant, backgroundColor), style]}
    >
      <Animated.View style={pressStyle}>{glyphs}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: {
    width: DRAWER_BUTTON_SIZE,
    height: DRAWER_BUTTON_SIZE,
  },
  glassDisc: {
    width: DRAWER_BUTTON_SIZE,
    height: DRAWER_BUTTON_SIZE,
    borderRadius: DRAWER_BUTTON_SIZE / 2,
  },
  glassContent: {
    width: DRAWER_BUTTON_SIZE,
    height: DRAWER_BUTTON_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  glyphSlot: {
    width: 24,
    height: 24,
  },
  glyphCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});