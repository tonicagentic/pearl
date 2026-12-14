import { Pressable, View } from "react-native";
import * as Haptics from "expo-haptics";
import { PlusIcon, type LucideIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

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
  const restingPad =
    Math.max(insets.bottom, 12) + 4 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;

  if (hidden) return null;

  return (
    <View pointerEvents="box-none" className="absolute inset-0 z-20">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
          onPress();
        }}
        className="absolute active:opacity-85"
        style={{ bottom: restingPad, right: EDGE }}
      >
        <LiquidGlassShell
          interactive
          fallbackColor={cardColor}
          style={{
            width: FAB_SIZE,
            height: FAB_SIZE,
            borderRadius: FAB_SIZE / 2,
          }}
          contentStyle={{
            width: FAB_SIZE,
            height: FAB_SIZE,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon as={icon} size={26} className="text-foreground" />
        </LiquidGlassShell>
      </Pressable>
    </View>
  );
}
