import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Dissolve scrolling hub rows under the liquid-glass nav (Workspace / Projects / Goals). */
export function HubScrollTopFade({
  height = 48,
}: {
  readonly height?: number;
}) {
  const background = usePearlScreenBackground();
  if (height <= 0) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.root, { height }]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="hubTopFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={background} stopOpacity="1" />
            <Stop offset="0.55" stopColor={background} stopOpacity="0.55" />
            <Stop offset="1" stopColor={background} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#hubTopFade)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
});