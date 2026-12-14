import type { FC, ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { ChevronRightIcon, SquarePenIcon, UserIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
// React 19 typings for this package are incomplete; cast for JSX.
import MaskedViewOrigin from "@react-native-masked-view/masked-view";

import { DRAWER_EDGE } from "@/components/navigation/drawer-rows";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/src/auth";
import { initials as viewerInitials } from "@/src/initials";
import {
  usePearlDrawerBackground,
  usePearlPressWash,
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
  const pressWash = usePearlPressWash();
  const { isAnonymous, viewerEmail, viewerName, viewerImage } = useAuth();
  const profileInitials = isAnonymous
    ? null
    : viewerInitials(viewerName, viewerEmail);
  const displayName = isAnonymous
    ? "Sign in"
    : viewerName?.trim() || viewerEmail?.split("@")[0]?.trim() || "Account";

  const bottomPad = Math.max(insets.bottom, 12);
  const solidHeight = FOOTER_PAD_TOP + FOOTER_CONTENT_HEIGHT + bottomPad;
  const totalHeight = solidHeight + FADE;
  const fadeEnd = FADE / totalHeight;

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      className="absolute inset-x-0 bottom-0 z-[11]"
      style={{ height: totalHeight, elevation: 11 }}
    >
      <View pointerEvents="none" className="absolute inset-0">
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <View className="flex-1 bg-transparent">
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
        className="flex-1 justify-end"
        style={{
          paddingHorizontal: DRAWER_EDGE + 4,
          paddingTop: FOOTER_PAD_TOP,
          paddingBottom: bottomPad,
        }}
      >
        <View
          className="flex-row items-center justify-between gap-2"
          style={{ minHeight: FOOTER_CONTENT_HEIGHT }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isAnonymous ? "Sign in" : "Settings"}
            testID={isAnonymous ? "e2e-sign-in" : "e2e-open-settings"}
            onPress={onProfilePress}
            className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2.5 rounded-full py-1 pl-1 pr-2.5"
            style={({ pressed }) => ({
              backgroundColor: pressed ? pressWash : "transparent",
            })}
          >
            {isAnonymous ? (
              <View className="size-9 items-center justify-center rounded-full bg-muted">
                <Icon as={UserIcon} className="size-4 text-foreground" />
              </View>
            ) : viewerImage ? (
              <UserAvatar
                image={viewerImage}
                name={viewerName}
                email={viewerEmail}
                size={36}
                shape="circle"
              />
            ) : (
              <View className="size-9 items-center justify-center rounded-full bg-muted">
                <Text variant="caption" tone="default" weight="semibold">
                  {profileInitials ?? "·"}
                </Text>
              </View>
            )}
            <View className="min-w-0 flex-1">
              <Text
                variant="secondary"
                weight="semibold"
                numberOfLines={1}
              >
                {displayName}
              </Text>
              <View className="flex-row items-center gap-0.5">
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {isAnonymous ? "Sync chats" : "Settings"}
                </Text>
                <Icon
                  as={ChevronRightIcon}
                  size={12}
                  className="text-muted-foreground"
                />
              </View>
            </View>
          </Pressable>

          <Button
            variant="primary"
            size="inline"
            icon={SquarePenIcon}
            label="Chat"
            accessibilityLabel="New chat"
            onPress={onNewChatPress}
          />
        </View>
      </View>
    </View>
  );
}
