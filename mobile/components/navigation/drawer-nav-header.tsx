import type { FC, ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { SearchIcon, UserIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated";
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
import { useAuth } from "@/src/auth";
import { initials as viewerInitials } from "@/src/initials";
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
/** Short dissolve below the control row — only visible once scrolled. */
const FADE = 28;

/** Content inset so list rows clear the sticky control band. */
export function useDrawerNavHeaderInset(): number {
  const insets = useSafeAreaInsets();
  return insets.top + HEADER_CONTROL_SIZE + HEADER_PAD_BOTTOM;
}

/**
 * Absolute frosted header over the drawer list. Mount *after* the FlatList so
 * BlurView can sample scrolling rows. Blur/fade stays hidden until scroll.
 */
export function DrawerNavHeader({
  onProfilePress,
  scrollY,
}: {
  readonly onProfilePress: () => void;
  readonly scrollY: SharedValue<number>;
}) {
  const insets = useSafeAreaInsets();
  const foregroundColor = usePearlForeground();
  const drawerBackground = usePearlDrawerBackground();
  const { isAnonymous, viewerEmail, viewerName } = useAuth();
  const profileInitials = isAnonymous
    ? null
    : viewerInitials(viewerName, viewerEmail);

  const solidHeight = insets.top + HEADER_CONTROL_SIZE + HEADER_PAD_BOTTOM;
  const totalHeight = solidHeight + FADE;

  const blurStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [0, 10],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      style={[styles.overlay, { height: totalHeight }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, blurStyle]}
      >
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <View style={styles.maskRoot}>
              <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
                <Defs>
                  <LinearGradient
                    id="drawerBlurMask"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <Stop offset="0" stopColor="#fff" stopOpacity="1" />
                    <Stop
                      offset={String(solidHeight / totalHeight)}
                      stopColor="#fff"
                      stopOpacity="1"
                    />
                    <Stop
                      offset={String(
                        (solidHeight + FADE * 0.5) / totalHeight,
                      )}
                      stopColor="#fff"
                      stopOpacity="0.4"
                    />
                    <Stop offset="1" stopColor="#fff" stopOpacity="0" />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#drawerBlurMask)" />
              </Svg>
            </View>
          }
        >
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={64}
              tint="default"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {/* Drawer-colored wash so the frost matches secondary, not system chrome. */}
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient
                id="drawerFrostTint"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <Stop
                  offset="0"
                  stopColor={drawerBackground}
                  stopOpacity="0.92"
                />
                <Stop
                  offset={String(solidHeight / totalHeight)}
                  stopColor={drawerBackground}
                  stopOpacity="0.78"
                />
                <Stop
                  offset={String((solidHeight + FADE * 0.55) / totalHeight)}
                  stopColor={drawerBackground}
                  stopOpacity="0.35"
                />
                <Stop
                  offset="1"
                  stopColor={drawerBackground}
                  stopOpacity="0"
                />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#drawerFrostTint)" />
          </Svg>
        </MaskedView>
      </Animated.View>

      <View
        pointerEvents="box-none"
        style={[styles.wrap, { paddingTop: insets.top }]}
      >
        <View style={styles.row}>
          <View accessible accessibilityLabel="Pearl" style={styles.logo}>
            <PearlIcon size={26} color={foregroundColor} />
          </View>

          <View style={styles.trailing}>
            <DrawerGlassButton
              accessibilityLabel="Search history"
              onPress={() => router.push("/chat-search")}
            >
              <Icon as={SearchIcon} className="size-5 text-foreground" />
            </DrawerGlassButton>
            <DrawerGlassButton
              accessibilityLabel={isAnonymous ? "Sign in" : "Settings"}
              onPress={onProfilePress}
            >
              {isAnonymous ? (
                <Icon as={UserIcon} className="size-5 text-foreground" />
              ) : (
                <Text style={[styles.initials, { color: foregroundColor }]}>
                  {profileInitials ?? "·"}
                </Text>
              )}
            </DrawerGlassButton>
          </View>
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
  trailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  initials: {
    fontSize: 13,
    fontWeight: "700",
  },
});
