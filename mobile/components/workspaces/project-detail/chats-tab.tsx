import { Text } from "react-native";
import { LegendList } from "@legendapp/list/react-native";

import {
  DRAWER_EDGE,
  DrawerChatRow,
} from "@/components/navigation/drawer-rows";
import type { ChatListItem } from "@/src/chats-client";

export function ProjectChatsTab({
  chats,
  activeChatId,
  mutedDot,
  contentBottom,
  onSelect,
}: {
  readonly chats: readonly ChatListItem[];
  readonly activeChatId: string | null;
  readonly mutedDot: string;
  readonly contentBottom: number;
  readonly onSelect: (chatId: string) => void;
}) {
  return (
    <LegendList
      className="flex-1"
      data={chats}
      keyExtractor={(chat) => chat.id}
      estimatedItemSize={64}
      recycleItems
      contentContainerStyle={{
        paddingHorizontal: DRAWER_EDGE,
        paddingTop: 12,
        paddingBottom: contentBottom,
      }}
      contentInsetAdjustmentBehavior="automatic"
      ListEmptyComponent={
        <Text className="px-3 py-4 text-sm text-muted-foreground">
          No chats yet.
        </Text>
      }
      renderItem={({ item: chat }) => (
        <DrawerChatRow
          chat={chat}
          mutedDot={mutedDot}
          selected={activeChatId === chat.id}
          onPress={() => onSelect(chat.id)}
        />
      )}
    />
  );
}
