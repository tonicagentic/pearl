import { LegendList } from "@legendapp/list/react-native";

import { EmptyState } from "@/components/ui/empty-state";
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
  onDetach,
}: {
  readonly chats: readonly ChatListItem[];
  readonly activeChatId: string | null;
  readonly mutedDot: string;
  readonly contentBottom: number;
  readonly onSelect: (chatId: string) => void;
  readonly onDetach: (chatId: string) => void;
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
      ListEmptyComponent={<EmptyState text="No chats yet." />}
      renderItem={({ item: chat }) => (
        <DrawerChatRow
          chat={chat}
          mutedDot={mutedDot}
          selected={activeChatId === chat.id}
          onPress={() => onSelect(chat.id)}
          onLongPress={() => onDetach(chat.id)}
        />
      )}
    />
  );
}
