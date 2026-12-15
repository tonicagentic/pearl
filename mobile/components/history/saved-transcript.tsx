import { FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";
import { useActiveChat } from "@/src/chat-context";
import { useNetworkStatus } from "@/src/network-status";

/** A saved copy is text only: no live controls, composer, or remote media. */
export function SavedTranscript({ top = 12 }: { top?: number }) {
  const { activeChatId, selectChat, savedTranscript } = useActiveChat();
  const { offline } = useNetworkStatus();
  const { bottom } = useSafeAreaInsets();
  return (
    <FlatList
      key={activeChatId}
      data={savedTranscript ?? []}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: top, paddingBottom: bottom + 80 }}
      keyExtractor={(turn, index) => `${index}:${turn.id}`}
      ListHeaderComponent={
        offline || !activeChatId ? (
          <Text variant="caption" className="mb-4">Offline · Viewing saved messages</Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => void selectChat(activeChatId, { switchToChatTab: false })}
            className="py-3"
          >
            <Text tone="primary">Viewing a saved copy. Tap to reconnect.</Text>
          </Pressable>
        )
      }
      ListEmptyComponent={<Text tone="muted">No saved messages in this chat.</Text>}
      renderItem={({ item }) => (
        <View className="mb-5 gap-1">
          <Text variant="caption" weight="medium">{item.role === "user" ? "You" : "Pearl"}</Text>
          <Text variant="label" selectable>{item.text}</Text>
        </View>
      )}
    />
  );
}
