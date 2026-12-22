import { Pressable, StyleSheet, View } from "react-native";
import { SearchIcon, UserIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FrostedEdge, usePearlFrostBlur } from "@/components/navigation/frosted-edge";
import { DRAWER_EDGE } from "@/components/navigation/drawer-rows";
import { Icon } from "@/components/ui/icon";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { Text } from "@/components/ui/text";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/src/auth";
import { initials as viewerInitials } from "@/src/initials";
import {
  usePearlCardBackground,
  usePearlDrawerBackground,
  usePearlHairlineBorder,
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
  onSearchPress,
}: {
  readonly onProfilePress: () => void;
  readonly onSearchPress: () => void;
}) {
  const insets = useSafeAreaInsets();
  const drawerBackground = usePearlDrawerBackground();
  const cardBackground = usePearlCardBackground();
  const hairline = usePearlHairlineBorder();
  const { isAnonymous, viewerEmail, viewerName, viewerImage } = useAuth();
  const profileInitials = isAnonymous
    ? null
    : viewerInitials(viewerName, viewerEmail);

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
          className="items-end justify-center"
          style={{ minHeight: FOOTER_CONTENT_HEIGHT }}
        >
          <LiquidGlassShell
            interactive
            fallbackColor={cardBackground}
            style={styles.control}
            contentStyle={styles.controlContent}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search history"
              onPress={onSearchPress}
              hitSlop={6}
              style={({ pressed }) => [
                styles.segment,
                pressed ? styles.pressed : null,
              ]}
            >
              <Icon as={SearchIcon} className="size-5 text-foreground" />
            </Pressable>

            <View
              pointerEvents="none"
              style={[styles.divider, { backgroundColor: hairline }]}
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isAnonymous ? "Sign in" : "Settings"}
              testID={isAnonymous ? "e2e-sign-in" : "e2e-open-settings"}
              onPress={onProfilePress}
              hitSlop={6}
              style={({ pressed }) => [
                styles.segment,
                pressed ? styles.pressed : null,
              ]}
            >
              {isAnonymous ? (
                <View className="size-8 items-center justify-center rounded-full bg-muted">
                  <Icon as={UserIcon} className="size-4 text-foreground" />
                </View>
              ) : viewerImage ? (
                <UserAvatar
                  image={viewerImage}
                  name={viewerName}
                  email={viewerEmail}
                  size={32}
                  shape="circle"
                />
              ) : (
                <View className="size-8 items-center justify-center rounded-full bg-muted">
                  <Text variant="caption" tone="default" weight="semibold">
                    {profileInitials ?? "·"}
                  </Text>
                </View>
              )}
            </Pressable>
          </LiquidGlassShell>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  control: {
    width: 104,
    height: FOOTER_CONTENT_HEIGHT,
    borderRadius: FOOTER_CONTENT_HEIGHT / 2,
  },
  controlContent: {
    width: 104,
    height: FOOTER_CONTENT_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
  },
  segment: {
    width: 52,
    height: FOOTER_CONTENT_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    position: "absolute",
    left: 52,
    top: 12,
    width: StyleSheet.hairlineWidth,
    height: FOOTER_CONTENT_HEIGHT - 24,
  },
  pressed: {
    opacity: 0.62,
  },
});
