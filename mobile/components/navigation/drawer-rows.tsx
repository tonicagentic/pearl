import type { ReactNode } from "react";
import {
  Pressable,
  View,
  type GestureResponderEvent,
} from "react-native";
import {
  MessageCircleIcon,
  type LucideIcon,
} from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import {
  MATRIX_DOT_LOADER_SIZE,
  MatrixDotLoader,
} from "@/components/ui/matrix-dot-loader";
import { Text } from "@/components/ui/text";
import { isDurableChatListItem } from "@/src/chat/chat-lane";
import {
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
  chatListPresence,
  chatPresenceAccessibilityLabel,
} from "@/src/chat-presence";
import type { ChatListItem } from "@/src/chats-client";
import { formatChatUpdatedAt } from "@/src/format-chat-updated-at";
import {
  usePearlDrawerSelectedBackground,
  usePearlPressWash,
} from "@/src/navigation-theme";

/** Outer list / nav stack inset — pairs with row horizontal pad. */
export const DRAWER_EDGE = 8;
/** Row content inset (icon + label). */
export const DRAWER_ROW_PAD_X = 12;
export const DRAWER_ROW_PAD_Y = 10;
export const DRAWER_ROW_MIN_HEIGHT = 44;
export const DRAWER_ROW_RADIUS = 12;
export const DRAWER_ICON_SLOT = 24;
export const DRAWER_ICON_GAP = 12;

/**
 * Destination / action row (Home, Goals, …). Icon slot matches chat rows
 * so the column rhythm stays one vertical line.
 */
export function DrawerLinkRow({
  label,
  icon: RowIcon,
  onPress,
  selected = false,
  badge,
}: {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly onPress: (event: GestureResponderEvent) => void;
  readonly selected?: boolean;
  readonly badge?: string;
}) {
  const pressWash = usePearlPressWash();
  const selectedBg = usePearlDrawerSelectedBackground();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge}` : label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-3 rounded-xl px-3 py-2.5"
      style={({ pressed }) => ({
        backgroundColor: selected
          ? selectedBg
          : pressed
            ? pressWash
            : "transparent",
      })}
    >
      <View className="size-6 items-center justify-center">
        <Icon as={RowIcon} className="size-5 text-foreground" />
      </View>
      <Text
        variant="label"
        weight="medium"
        className="min-w-0 flex-1 shrink"
        numberOfLines={1}
      >
        {label}
      </Text>
      {badge ? (
        <Text
          variant="caption"
          tone="muted"
          weight="medium"
          className="shrink-0 tabular-nums"
          numberOfLines={1}
        >
          {badge}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** True when `pathname` is this drawer destination (or a nested screen under it). */
export function isDrawerHrefActive(
  pathname: string | null | undefined,
  href: string,
): boolean {
  if (!pathname) return false;
  if (href === "/") {
    return pathname === "/" || pathname.startsWith("/chat");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Recent-chat row for drawer chrome only (History page keeps its own rows). */
export function DrawerChatRow({
  chat,
  selected,
  mutedDot,
  onPress,
  onLongPress,
}: {
  readonly chat: ChatListItem;
  readonly selected: boolean;
  readonly mutedDot: string;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  const presence = chatListPresence(chat);
  const durable = isDurableChatListItem(chat);
  const when = formatChatUpdatedAt(chat.updatedAt);
  const selectedBg = usePearlDrawerSelectedBackground();
  const pressWash = usePearlPressWash();
  const markColor =
    presence === "waiting"
      ? CHAT_PRESENCE_AMBER
      : presence === "unread"
        ? CHAT_PRESENCE_BLUE
        : null;
  const baseA11y = chatPresenceAccessibilityLabel(chat.title, presence);
  const accessibilityLabel = `${baseA11y}, ${durable ? "durable session" : "quick chat"}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      className="min-h-11 flex-row items-center gap-3 rounded-xl px-3 py-2.5"
      style={({ pressed }) => ({
        backgroundColor: selected
          ? selectedBg
          : pressed
            ? pressWash
            : "transparent",
      })}
    >
      <View className="relative size-6 items-center justify-center">
        {presence === "working" ? (
          <View
            className="items-center justify-center"
            style={{
              width: MATRIX_DOT_LOADER_SIZE,
              height: MATRIX_DOT_LOADER_SIZE,
            }}
          >
            <MatrixDotLoader baseColor={mutedDot} />
          </View>
        ) : durable ? (
          <View className="bg-foreground/10 size-6 items-center justify-center rounded-full">
            <Icon as={JobsLoopIcon} size={13} className="text-foreground" />
          </View>
        ) : (
          <Icon
            as={MessageCircleIcon}
            size={15}
            className="text-muted-foreground/75"
          />
        )}
        {presence !== "working" && markColor ? (
          <View
            className="border-background absolute -right-0.5 -top-0.5 size-2.5 rounded-full border"
            style={{ backgroundColor: markColor }}
          />
        ) : null}
      </View>
      <Text
        variant="body"
        className="min-w-0 flex-1 shrink"
        numberOfLines={1}
      >
        {chat.title}
      </Text>
      {durable ? (
        <View className="bg-foreground/[0.07] shrink-0 rounded-md px-1.5 py-0.5">
          <Text
            variant="caption"
            tone="muted"
            weight="medium"
            className="text-[11px] leading-[13px]"
            numberOfLines={1}
          >
            Agent
          </Text>
        </View>
      ) : null}
      {when ? (
        <Text
          variant="secondary"
          tone="muted"
          className="shrink-0"
          style={{ fontVariant: ["tabular-nums"] }}
          numberOfLines={1}
        >
          {when}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function DrawerSectionLabel({
  children,
  actionLabel,
  actionAccessibilityLabel,
  onActionPress,
}: {
  readonly children: ReactNode;
  readonly actionLabel?: string;
  readonly actionAccessibilityLabel?: string;
  readonly onActionPress?: () => void;
}) {
  return (
    <View className="flex-row items-center pb-1 pr-3 pt-2.5">
      <Text
        variant="secondary"
        tone="muted"
        weight="semibold"
        className="flex-1 px-3"
      >
        {children}
      </Text>
      {actionLabel && onActionPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          hitSlop={8}
          onPress={onActionPress}
          className="min-h-7 min-w-7 items-center justify-center px-1"
        >
          <Text variant="label" tone="muted" weight="medium">
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
