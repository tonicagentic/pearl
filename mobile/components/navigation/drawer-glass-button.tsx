import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { HEADER_CONTROL_SIZE } from "@/components/navigation/screen-chrome";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { usePearlCardBackground } from "@/src/navigation-theme";

/** Circular liquid-glass control matching ScreenChrome toolbar discs. */
export function DrawerGlassButton({
  accessibilityLabel,
  testID,
  onPress,
  children,
}: {
  readonly accessibilityLabel: string;
  readonly testID?: string;
  readonly onPress?: () => void;
  readonly children: ReactNode;
}) {
  const cardColor = usePearlCardBackground();
  const radius = HEADER_CONTROL_SIZE / 2;
  const inner = (
    <LiquidGlassShell
      interactive={onPress != null}
      fallbackColor={cardColor}
      style={{
        width: HEADER_CONTROL_SIZE,
        height: HEADER_CONTROL_SIZE,
        borderRadius: radius,
      }}
      contentStyle={styles.content}
    >
      {children}
    </LiquidGlassShell>
  );

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        style={styles.hit}
      >
        {inner}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.hit, pressed ? styles.pressed : null]}
    >
      {inner}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: {
    width: HEADER_CONTROL_SIZE,
    height: HEADER_CONTROL_SIZE,
  },
  content: {
    width: HEADER_CONTROL_SIZE,
    height: HEADER_CONTROL_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.85,
  },
});
