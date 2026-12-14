import { StyleSheet, View } from "react-native";
import { Button, Host, Menu, RNHostView } from "@expo/ui/swift-ui";
import { accessibilityLabel } from "@expo/ui/swift-ui/modifiers";
import * as Haptics from "expo-haptics";
import { PlusIcon } from "@/components/ui/icons";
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

/** List padding so rows clear the Add FAB. */
export const LIQUID_GLASS_ADD_FAB_CLEARANCE = FAB_SIZE + 28;

export type LiquidGlassAddFabItem = {
  readonly label: string;
  readonly systemImage: string;
  readonly onPress: () => void;
};

/** Bottom-right liquid-glass + that opens a native SwiftUI menu. */
export function LiquidGlassAddFab({
  items,
  hidden = false,
  accessibilityName = "Add",
}: {
  readonly items: readonly LiquidGlassAddFabItem[];
  readonly hidden?: boolean;
  readonly accessibilityName?: string;
}) {
  const insets = useSafeAreaInsets();
  const cardColor = usePearlCardBackground();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const restingPad =
    Math.max(insets.bottom, 12) + 4 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;

  if (hidden || items.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={styles.host}>
      <View style={[styles.fab, { bottom: restingPad, right: EDGE }]}>
        <Host matchContents style={{ backgroundColor: "transparent" }}>
          <Menu
            label={
              <RNHostView matchContents>
                <View
                  onTouchStart={() => {
                    void Haptics.impactAsync(
                      Haptics.ImpactFeedbackStyle.Light,
                    ).catch(() => {});
                  }}
                >
                  <LiquidGlassShell
                    interactive
                    fallbackColor={cardColor}
                    style={styles.shell}
                    contentStyle={styles.content}
                  >
                    <Icon
                      as={PlusIcon}
                      size={26}
                      color={foregroundColor ?? "#111111"}
                    />
                  </LiquidGlassShell>
                </View>
              </RNHostView>
            }
            modifiers={[accessibilityLabel(accessibilityName)]}
          >
            {items.map((item) => (
              <Button
                key={item.label}
                label={item.label}
                systemImage={item.systemImage as never}
                onPress={item.onPress}
              />
            ))}
          </Menu>
        </Host>
      </View>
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
});
