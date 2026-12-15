import {
  Pressable,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { DrawerMenuIcon } from "@/components/ui/icons";
import {
  usePearlCardBackground,
  usePearlForeground,
} from "@/src/navigation-theme";

/** Hit target + disc diameter — keep width === height for a true circle. */
export const DRAWER_BUTTON_SIZE = 44;

// Native toolbar buttons need an image source. These masks use DrawerMenu[24].
export const DRAWER_TOOLBAR_ICON: ImageSourcePropType = require("../../assets/drawer-menu.png");

/**
 * Menu handle: two bars (top slightly longer).
 * - `disc` (default): ChatGPT-style soft circle + shadow (Android / opaque headers).
 * - `bare`: glyph only for iOS liquid-glass toolbar so it morphs into back.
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
  const bare = variant === "bare";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={[
        {
          width: DRAWER_BUTTON_SIZE,
          height: DRAWER_BUTTON_SIZE,
          aspectRatio: 1,
          // Fully round geometric circle (avoid continuous squircle).
          borderRadius: DRAWER_BUTTON_SIZE / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: bare ? "transparent" : backgroundColor,
          shadowColor: "#000",
          shadowOpacity: bare ? 0 : 0.16,
          shadowRadius: bare ? 0 : 10,
          shadowOffset: { width: 0, height: bare ? 0 : 3 },
          elevation: bare ? 0 : 4,
        },
        style,
      ]}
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
