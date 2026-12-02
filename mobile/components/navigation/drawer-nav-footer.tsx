import type { FC, ReactNode } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { BlurView } from "expo-blur";
import { SquarePenIcon, UserIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
// React 19 typings for this package are incomplete; cast for JSX.
import MaskedViewOrigin from "@react-native-masked-view/masked-view";
import { useCSSVariable } from "uniwind";

import { DrawerGlassButton } from "@/components/navigation/drawer-glass-button";
import { DRAWER_EDGE } from "@/components/navigation/drawer-rows";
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

const FOOTER_PAD_TOP = 8;
const FOOTER_CONTENT_HEIGHT = 48;
/** Dissolve above the control row so threads fade into the footer. */
const FADE = 48;

/** Content inset so list rows can clear the sticky footer controls. */
export function useDrawerNavFooterInset(): number {
  const insets = useSafeAreaInsets();
  return (
    FOOTER_PAD_TOP + FOOTER_CONTENT_HEIGHT + Math.max(insets.bottom, 12)
  );
}

/**
 * Absolute frosted footer over the drawer list. Mount *after* the FlatList so
 * BlurView can sample scrolling rows. Fade dissolves upward into the threads.
 */
export function DrawerNavFooter({
  onProfilePress,
  onNewChatPress,
}: {
  readonly onProfilePress: () => void;
  readonly onNewChatPress: () => void;
}) {
  const insets = useSafeAreaInsets();
  const drawerBackground = usePearlDrawerBackground();
  const foregroundColor = usePearlForeground();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const { isAnonymous, viewerEmail, viewerName } = useAuth();
  const profileInitials = isAnonymous
    ? null
    : viewerInitials(viewerName, viewerEmail);

  const bottomPad = Math.max(insets.bottom, 12);
  const solidHeight = FOOTER_PAD_TOP + FOOTER_CONTENT_HEIGHT + bottomPad;
  const totalHeight = solidHeight + FADE;
  const fadeEnd = FADE / totalHeight;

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
                    id="drawerFooterBlurMask"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <Stop offset="0" stopColor="#fff" stopOpacity="0" />
                    <Stop
                      offset={String(fadeEnd * 0.5)}
                      stopColor="#fff"
                      stopOpacity="0.25"
                    />
                    <Stop
                      offset={String(fadeEnd)}
                      stopColor="#fff"
                      stopOpacity="0.7"
                    />
                    <Stop offset="1" stopColor="#fff" stopOpacity="0.85" />
                  </LinearGradient>
                </Defs>
                <Rect
                  width="100%"
                  height="100%"
                  fill="url(#drawerFooterBlurMask)"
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
                id="drawerFooterFrostTint"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <Stop
                  offset="0"
                  stopColor={drawerBackground}
                  stopOpacity="0"
                />
                <Stop
                  offset={String(fadeEnd * 0.5)}
                  stopColor={drawerBackground}
                  stopOpacity="0.12"
                />
                <Stop
                  offset={String(fadeEnd)}
                  stopColor={drawerBackground}
                  stopOpacity="0.28"
                />
                <Stop
                  offset="1"
                  stopColor={drawerBackground}
                  stopOpacity="0.4"
                />
              </LinearGradient>
            </Defs>
            <Rect
              width="100%"
              height="100%"
              fill="url(#drawerFooterFrostTint)"
            />
          </Svg>
        </MaskedView>
      </View>

      <View
        pointerEvents="box-none"
        style={[styles.wrap, { paddingBottom: bottomPad }]}
      >
        <View style={styles.row}>
          <DrawerGlassButton
            accessibilityLabel={isAnonymous ? "Sign in" : "Settings"}
            testID={isAnonymous ? "e2e-sign-in" : "e2e-open-settings"}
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

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={onNewChatPress}
            style={({ pressed }) => [
              styles.chatPill,
              {
                backgroundColor: foregroundColor,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <Icon
              as={SquarePenIcon}
              size={18}
              color={backgroundColor ?? "#fff"}
            />
            <Text
              style={[
                styles.chatPillLabel,
                { color: backgroundColor ?? "#fff" },
              ]}
            >
              Chat
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 11,
    elevation: 11,
  },
  maskRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  wrap: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: DRAWER_EDGE + 4,
    paddingTop: FOOTER_PAD_TOP,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: FOOTER_CONTENT_HEIGHT,
  },
  chatPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  chatPillLabel: {
    fontSize: 16,
    fontWeight: "600",
  },
  initials: {
    fontSize: 13,
    fontWeight: "700",
  },
});
