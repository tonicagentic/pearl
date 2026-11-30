import { Pressable, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";

import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { Text } from "@/components/ui/text";

export function GoalChatsTab({
  chats,
  onAdd,
  onSelect,
  contentBottom,
}: {
  readonly chats: readonly {
    readonly id: string;
    readonly title: string | null;
    readonly updatedAt: string;
  }[];
  readonly onAdd: () => void;
  readonly onSelect: (chatId: string) => void;
  readonly contentBottom: number;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Chats
        </Text>
        <Pressable onPress={onAdd}>
          <Text className="text-sm text-muted-foreground">Add</Text>
        </Pressable>
      </View>
      <View className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/40">
        {chats.length === 0 ? (
          <EmptyRow text="No chats yet." />
        ) : (
          <LegendList
            className="flex-1"
            data={chats}
            keyExtractor={(chat) => chat.id}
            estimatedItemSize={56}
            recycleItems
            contentContainerStyle={{ paddingBottom: contentBottom }}
            contentInsetAdjustmentBehavior="automatic"
            renderItem={({ item: chat }) => (
              <LinkRow
                title={chat.title || "Untitled"}
                subtitle={new Date(chat.updatedAt).toLocaleDateString()}
                onPress={() => onSelect(chat.id)}
              />
            )}
          />
        )}
      </View>
    </View>
  );
}
