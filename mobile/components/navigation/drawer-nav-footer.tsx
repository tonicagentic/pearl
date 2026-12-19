import { Pressable, StyleSheet, View } from "react-native";
import { ChevronRightIcon, NewChatIcon, UserIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FrostedEdge, usePearlFrostBlur } from "@/components/navigation/frosted-edge";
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
  const frostBlur = usePearlFrostBlur();

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      className="absolute inset-x-0 bottom-0 z-[11]"
      style={{ height: totalHeight, elevation: 11 }}
    >
      <FrostedEdge
        edge="bottom"
        fadeLength={FADE}
        solidBandHeight={solidHeight}
        backgroundColor={drawerBackground}
        blurEnabled={frostBlur}
        style={StyleSheet.absoluteFill}
      />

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
            icon={NewChatIcon}
            label="Chat"
            accessibilityLabel="New chat"
            onPress={onNewChatPress}
          />
        </View>
      </View>
    </View>
  );
}
