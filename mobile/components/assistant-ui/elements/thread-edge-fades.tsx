import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { KeyboardHeightContext } from "@/components/assistant-ui/elements/ios-keyboard-layout.aui";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Soft top/bottom fades so message overflow dissolves into the chrome. */
export function ThreadEdgeFades({
  topHeight,
  bottomHeight,
  bottomSolidHeight = 0,
}: {
  readonly topHeight: number;
  readonly bottomHeight: number;
  /**
   * Solid mask under a transparent bottom tab bar (sits behind ComposerDock
   * so scrolled text never bleeds through tab icons and the composer shadow
   * stays unclipped). Fades away while the keyboard is raised.
   */
  readonly bottomSolidHeight?: number;
}) {
  const background = usePearlScreenBackground();
  const keyboardHeight = useContext(KeyboardHeightContext);

  const solidMaskStyle = useAnimatedStyle(() => {
    const lifted = keyboardHeight?.value ?? 0;
    return {
      opacity: interpolate(lifted, [0, 80], [1, 0], Extrapolation.CLAMP),
    };
  });

  const fadeContainerStyle = useAnimatedStyle(() => {
    const lifted = keyboardHeight?.value ?? 0;
    const offset =
      bottomSolidHeight > 0
        ? interpolate(
            lifted,
            [0, 80],
            [bottomSolidHeight, 0],
            Extrapolation.CLAMP,
          )
        : 0;
    return { bottom: offset };
  });

  const fadeHeight =
    bottomSolidHeight > 0
      ? Math.max(56, bottomHeight - bottomSolidHeight + 16)
      : bottomHeight;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {topHeight > 0 ? (
        <View style={[styles.top, { height: topHeight }]}>
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="threadTopFade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={background} stopOpacity="1" />
                <Stop offset="0.55" stopColor={background} stopOpacity="0.55" />
                <Stop offset="1" stopColor={background} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#threadTopFade)" />
          </Svg>
        </View>
      ) : null}
      {bottomSolidHeight > 0 ? (
        <Animated.View
          style={[
            styles.bottom,
            { height: bottomSolidHeight, backgroundColor: background },
            solidMaskStyle,
          ]}
        />
      ) : null}
      {fadeHeight > 0 ? (
        <Animated.View
          style={[styles.bottom, { height: fadeHeight }, fadeContainerStyle]}
        >
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="threadBottomFade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={background} stopOpacity="0" />
                <Stop offset="0.45" stopColor={background} stopOpacity="0.55" />
                <Stop offset="1" stopColor={background} stopOpacity="1" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#threadBottomFade)" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  bottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
  },
});
