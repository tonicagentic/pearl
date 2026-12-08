import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { PlusIcon, type LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { usePearlCardBackground } from "@/src/navigation-theme";

const EDGE = 16;
const FAB_SIZE = 56;

/** List padding so rows clear the Magic Plus FAB. */
export const TASK_MAGIC_PLUS_CLEARANCE = FAB_SIZE + 28;

/** Bottom-right liquid-glass FAB (plus by default; compose for entity new-chat). */
export function TaskMagicPlusFab({
  onPress,
  accessibilityLabel = "New task",
  hidden = false,
  icon = PlusIcon,
}: {
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
  /** Hide while the quick-add sheet is open so it cannot steal touches. */
  readonly hidden?: boolean;
  readonly icon?: LucideIcon;
}) {
  const insets = useSafeAreaInsets();
  const cardColor = usePearlCardBackground();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const restingPad =
    Math.max(insets.bottom, 12) + 4 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;

  if (hidden) return null;

  return (
    <View pointerEvents="box-none" style={styles.host}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
          onPress();
        }}
        style={({ pressed }) => [
          styles.fab,
          { bottom: restingPad, right: EDGE },
          pressed ? styles.pressed : null,
        ]}
      >
        <LiquidGlassShell
          interactive
          fallbackColor={cardColor}
          style={styles.shell}
          contentStyle={styles.content}
        >
          <Icon as={icon} size={26} color={foregroundColor ?? "#111111"} />
        </LiquidGlassShell>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
  },
  fab: {
    position: "absolute",
  },
  shell: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
  },
  content: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.85,
  },
});
