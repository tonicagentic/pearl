import type { FC, ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import MaskedViewOrigin from "@react-native-masked-view/masked-view";

const MaskedView = MaskedViewOrigin as unknown as FC<{
  readonly style?: object;
  readonly maskElement: ReactNode;
  readonly children?: ReactNode;
}>;

const DEFAULT_BLUR_INTENSITY = 40;

/** iOS backdrop blur for frosted chrome; off when Reduce Transparency is on. */
export function usePearlFrostBlur(): boolean {
  const [enabled, setEnabled] = useState(
    () => Platform.OS === "ios",
  );

  useEffect(() => {
    if (Platform.OS !== "ios") {
      setEnabled(false);
      return;
    }
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (reduce) => {
        if (mounted) setEnabled(!reduce);
      },
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((reduce) => {
        if (mounted) setEnabled(!reduce);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return enabled;
}

type FrostedEdgeProps = {
  readonly edge: "top" | "bottom";
  /** Dissolve band (above solid on bottom edge, below solid on top edge). */
  readonly fadeLength: number;
  /** Opaque-ish band hugging the screen edge (tab row, header controls, etc.). */
  readonly solidBandHeight: number;
  readonly backgroundColor: string;
  readonly blurIntensity?: number;
  readonly blurEnabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
};

/**
 * Masked blur + tint for sticky header/footer chrome. Mount after scroll content
 * in the same stacking context so iOS BlurView samples scrolling pixels.
 */
export function FrostedEdge({
  edge,
  fadeLength,
  solidBandHeight,
  backgroundColor,
  blurIntensity = DEFAULT_BLUR_INTENSITY,
  blurEnabled = true,
  style,
}: FrostedEdgeProps) {
  const uid = useId().replace(/:/g, "");
  const totalHeight = fadeLength + solidBandHeight;
  if (totalHeight <= 0) return null;

  const fadeEnd = edge === "bottom" ? fadeLength / totalHeight : undefined;
  const fadeStart =
    edge === "top" ? solidBandHeight / totalHeight : undefined;

  const showBlur = Platform.OS === "ios" && blurEnabled;

  const bottomMaskStops = [
    <Stop key="bm0" offset="0" stopColor="#fff" stopOpacity="0" />,
    <Stop
      key="bm1"
      offset={String((fadeEnd ?? 0) * 0.5)}
      stopColor="#fff"
      stopOpacity="0.25"
    />,
    <Stop
      key="bm2"
      offset={String(fadeEnd ?? 0)}
      stopColor="#fff"
      stopOpacity="0.7"
    />,
    <Stop key="bm3" offset="1" stopColor="#fff" stopOpacity="0.85" />,
  ];

  const topMaskStops = [
    <Stop key="tm0" offset="0" stopColor="#fff" stopOpacity="0.85" />,
    <Stop
      key="tm1"
      offset={String(fadeStart ?? 0)}
      stopColor="#fff"
      stopOpacity="0.7"
    />,
    <Stop
      key="tm2"
      offset={String((fadeStart ?? 0) + (1 - (fadeStart ?? 0)) * 0.5)}
      stopColor="#fff"
      stopOpacity="0.25"
    />,
    <Stop key="tm3" offset="1" stopColor="#fff" stopOpacity="0" />,
  ];

  const bottomTintStops = [
    <Stop key="bt0" offset="0" stopColor={backgroundColor} stopOpacity="0" />,
    <Stop
      key="bt1"
      offset={String((fadeEnd ?? 0) * 0.5)}
      stopColor={backgroundColor}
      stopOpacity="0.12"
    />,
    <Stop
      key="bt2"
      offset={String(fadeEnd ?? 0)}
      stopColor={backgroundColor}
      stopOpacity="0.28"
    />,
    <Stop key="bt3" offset="1" stopColor={backgroundColor} stopOpacity="0.4" />,
  ];

  const topTintStops = [
    <Stop key="tt0" offset="0" stopColor={backgroundColor} stopOpacity="0.4" />,
    <Stop
      key="tt1"
      offset={String(fadeStart ?? 0)}
      stopColor={backgroundColor}
      stopOpacity="0.28"
    />,
    <Stop
      key="tt2"
      offset={String((fadeStart ?? 0) + (1 - (fadeStart ?? 0)) * 0.5)}
      stopColor={backgroundColor}
      stopOpacity="0.12"
    />,
    <Stop key="tt3" offset="1" stopColor={backgroundColor} stopOpacity="0" />,
  ];

  const bottomFallbackStops = [
    <Stop key="bf0" offset="0" stopColor={backgroundColor} stopOpacity="0" />,
    <Stop
      key="bf1"
      offset="0.55"
      stopColor={backgroundColor}
      stopOpacity="0.55"
    />,
    <Stop key="bf2" offset="1" stopColor={backgroundColor} stopOpacity="1" />,
  ];

  const topFallbackStops = [
    <Stop key="tf0" offset="0" stopColor={backgroundColor} stopOpacity="1" />,
    <Stop
      key="tf1"
      offset="0.45"
      stopColor={backgroundColor}
      stopOpacity="0.55"
    />,
    <Stop key="tf2" offset="1" stopColor={backgroundColor} stopOpacity="0" />,
  ];

  const solidBandStyle =
    edge === "bottom"
      ? { bottom: 0, height: solidBandHeight }
      : { top: 0, height: solidBandHeight };

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { height: totalHeight }, style]}
    >
      {solidBandHeight > 0 ? (
        <View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              right: 0,
              backgroundColor,
            },
            solidBandStyle,
          ]}
        />
      ) : null}
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <View className="flex-1 bg-transparent">
            <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient
                  id={`frostMask-${uid}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  {edge === "bottom" ? bottomMaskStops : topMaskStops}
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#frostMask-${uid})`} />
            </Svg>
          </View>
        }
      >
        {showBlur ? (
          <BlurView
            intensity={blurIntensity}
            tint="default"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient
              id={`frostTint-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              {edge === "bottom" ? bottomTintStops : topTintStops}
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#frostTint-${uid})`} />
        </Svg>
        {!showBlur ? (
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient
                id={`frostFallback-${uid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                {edge === "bottom" ? bottomFallbackStops : topFallbackStops}
              </LinearGradient>
            </Defs>
            <Rect
              width="100%"
              height="100%"
              fill={`url(#frostFallback-${uid})`}
            />
          </Svg>
        ) : null}
      </MaskedView>
    </View>
  );
}