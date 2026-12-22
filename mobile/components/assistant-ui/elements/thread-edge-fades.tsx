import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { KeyboardHeightContext } from "@/components/assistant-ui/elements/ios-keyboard-layout.aui";
import {
  FrostedEdge,
  usePearlFrostBlur,
} from "@/components/navigation/frosted-edge";
import { BOTTOM_CHROME_FADE } from "@/components/navigation/native-tab-layout";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Soft top fade so message overflow dissolves into the nav chrome. */
export function ThreadEdgeFades({
  topHeight,
  bottomSolidHeight = 0,
}: {
  readonly topHeight: number;
  /**
   * Frosted mask under the floating composer + home tab bar. Fades away while
   * the keyboard is raised.
   */
  readonly bottomSolidHeight?: number;
}) {
  const background = usePearlScreenBackground();
  const frostBlur = usePearlFrostBlur();
  const keyboardHeight = useContext(KeyboardHeightContext);

  const bottomFrostHeight =
    bottomSolidHeight > 0 ? bottomSolidHeight + BOTTOM_CHROME_FADE : 0;

  const solidMaskStyle = useAnimatedStyle(() => {
    const lifted = keyboardHeight?.value ?? 0;
    return {
      opacity: interpolate(lifted, [0, 80], [1, 0], Extrapolation.CLAMP),
    };
  });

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
      {bottomFrostHeight > 0 ? (
        <Animated.View
          style={[
            styles.bottom,
            { height: bottomFrostHeight },
            solidMaskStyle,
          ]}
        >
          <FrostedEdge
            edge="bottom"
            fadeLength={BOTTOM_CHROME_FADE}
            solidBandHeight={bottomSolidHeight}
            backgroundColor={background}
            blurEnabled={frostBlur}
            style={StyleSheet.absoluteFill}
          />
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
    zIndex: 14,
  },
});