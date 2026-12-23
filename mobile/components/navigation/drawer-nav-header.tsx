import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FrostedEdge, usePearlFrostBlur } from "@/components/navigation/frosted-edge";
import {
  DRAWER_EDGE,
  DRAWER_ROW_PAD_X,
} from "@/components/navigation/drawer-rows";
import { HEADER_CONTROL_SIZE } from "@/components/navigation/screen-chrome";
import {
  usePearlDrawerBackground,
  usePearlForeground,
} from "@/src/navigation-theme";

const HEADER_PAD_BOTTOM = 8;
const WORDMARK_WIDTH = 88;
const WORDMARK_HEIGHT = 22;
/** Dissolve below the control row so threads fade under the header. */
const FADE = 48;

/** Content inset so list rows clear the sticky control band. */
export function useDrawerNavHeaderInset(): number {
  const insets = useSafeAreaInsets();
  return insets.top + HEADER_CONTROL_SIZE + HEADER_PAD_BOTTOM;
}

/**
 * Absolute frosted header over the drawer list. Mount *after* the FlatList so
 * BlurView can sample scrolling rows. Fade dissolves downward into the threads.
 */
export function DrawerNavHeader() {
  const insets = useSafeAreaInsets();
  const foregroundColor = usePearlForeground();
  const drawerBackground = usePearlDrawerBackground();

  const solidHeight = insets.top + HEADER_CONTROL_SIZE + HEADER_PAD_BOTTOM;
  const totalHeight = solidHeight + FADE;
  const frostBlur = usePearlFrostBlur();

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      className="absolute inset-x-0 top-0 z-10"
      style={{ height: totalHeight, elevation: 10 }}
    >
      <FrostedEdge
        edge="top"
        fadeLength={FADE}
        solidBandHeight={solidHeight}
        backgroundColor={drawerBackground}
        blurEnabled={frostBlur}
        style={StyleSheet.absoluteFill}
      />

      <View
        pointerEvents="box-none"
        style={{
          paddingTop: insets.top,
          paddingHorizontal: DRAWER_EDGE + DRAWER_ROW_PAD_X,
          paddingBottom: HEADER_PAD_BOTTOM,
        }}
      >
        <View
          className="flex-row items-center"
          style={{ minHeight: HEADER_CONTROL_SIZE }}
        >
          <View
            accessible
            accessibilityLabel="Pearl"
            className="justify-center"
            style={{
              height: HEADER_CONTROL_SIZE,
            }}
          >
            <Image
              source={require("../../assets/pearl-wordmark.png")}
              contentFit="contain"
              style={{
                width: WORDMARK_WIDTH,
                height: WORDMARK_HEIGHT,
                tintColor: foregroundColor,
              }}
            />
          </View>
        </View>
      </View>
    </View>
  );
}
