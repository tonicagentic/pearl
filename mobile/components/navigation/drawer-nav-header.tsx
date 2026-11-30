import type { FC, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { SearchIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
// React 19 typings for this package are incomplete; cast for JSX.
import MaskedViewOrigin from "@react-native-masked-view/masked-view";

import { DrawerGlassButton } from "@/components/navigation/drawer-glass-button";
import {
  DRAWER_EDGE,
  DRAWER_ROW_PAD_X,
} from "@/components/navigation/drawer-rows";
import { HEADER_CONTROL_SIZE } from "@/components/navigation/screen-chrome";
import { PearlIcon } from "@/components/pearl-icon";
import { Icon } from "@/components/ui/icon";
import {
  usePearlDrawerBackground,
  usePearlForeground,
} from "@/src/navigation-theme";

const MaskedView = MaskedViewOrigin as unknown as FC<{
  readonly style?: object;
  readonly maskElement: ReactNode;
  readonly children?: ReactNode;
}>;

const HEADER_PAD_BOTTOM = 8;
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
  const fadeStart = solidHeight / totalHeight;

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      style={[styles.overlay, { height: totalHeight }]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <View style={styles.maskRoot}>
              <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
                <Defs>
                  <LinearGradient
                    id="drawerHeaderBlurMask"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <Stop offset="0" stopColor="#fff" stopOpacity="0.85" />
                    <Stop
                      offset={String(fadeStart)}
                      stopColor="#fff"
                      stopOpacity="0.7"
                    />
                    <Stop
                      offset={String(fadeStart + (1 - fadeStart) * 0.5)}
                      stopColor="#fff"
                      stopOpacity="0.25"
                    />
                    <Stop offset="1" stopColor="#fff" stopOpacity="0" />
                  </LinearGradient>
                </Defs>
                <Rect
                  width="100%"
                  height="100%"
                  fill="url(#drawerHeaderBlurMask)"
                />
              </Svg>
            </View>
          }
        >
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={40}
              tint="default"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient
                id="drawerHeaderFrostTint"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <Stop
                  offset="0"
                  stopColor={drawerBackground}
                  stopOpacity="0.4"
                />
                <Stop
                  offset={String(fadeStart)}
                  stopColor={drawerBackground}
                  stopOpacity="0.28"
                />
                <Stop
                  offset={String(fadeStart + (1 - fadeStart) * 0.5)}
                  stopColor={drawerBackground}
                  stopOpacity="0.12"
                />
                <Stop
                  offset="1"
                  stopColor={drawerBackground}
                  stopOpacity="0"
                />
              </LinearGradient>
            </Defs>
            <Rect
              width="100%"
              height="100%"
              fill="url(#drawerHeaderFrostTint)"
            />
          </Svg>
        </MaskedView>
      </View>

      <View
        pointerEvents="box-none"
        style={[styles.wrap, { paddingTop: insets.top }]}
      >
        <View style={styles.row}>
          <View accessible accessibilityLabel="Pearl" style={styles.logo}>
            <PearlIcon size={26} color={foregroundColor} />
          </View>

          <DrawerGlassButton
            accessibilityLabel="Search history"
            onPress={() => router.push("/chat-search")}
          >
            <Icon as={SearchIcon} className="size-5 text-foreground" />
          </DrawerGlassButton>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    elevation: 10,
  },
  maskRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  wrap: {
    paddingHorizontal: DRAWER_EDGE + DRAWER_ROW_PAD_X,
    paddingBottom: HEADER_PAD_BOTTOM,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: HEADER_CONTROL_SIZE,
  },
  logo: {
    width: HEADER_CONTROL_SIZE,
    height: HEADER_CONTROL_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
});
