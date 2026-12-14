import type { FC, ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { SearchIcon } from "@/components/ui/icons";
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
      className="absolute inset-x-0 top-0 z-10"
      style={{ height: totalHeight, elevation: 10 }}
    >
      <View pointerEvents="none" className="absolute inset-0">
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <View className="flex-1 bg-transparent">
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
        style={{
          paddingTop: insets.top,
          paddingHorizontal: DRAWER_EDGE + DRAWER_ROW_PAD_X,
          paddingBottom: HEADER_PAD_BOTTOM,
        }}
      >
        <View
          className="flex-row items-center justify-between"
          style={{ minHeight: HEADER_CONTROL_SIZE }}
        >
          <View
            accessible
            accessibilityLabel="Pearl"
            className="items-center justify-center"
            style={{
              width: HEADER_CONTROL_SIZE,
              height: HEADER_CONTROL_SIZE,
            }}
          >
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
