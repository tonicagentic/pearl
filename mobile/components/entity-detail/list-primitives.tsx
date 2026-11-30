import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";

/** Empty state row for entity detail list tabs. */
export function EmptyRow({ text }: { readonly text: string }) {
  return (
    <Text className="px-3 py-4 text-sm text-muted-foreground">{text}</Text>
  );
}

/** Tappable list row for notes/chats/links in entity detail tabs. */
export function LinkRow({
  title,
  subtitle,
  onPress,
  onLongPress,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={onLongPress ? "Long press to delete" : undefined}
      className="min-h-11 justify-center border-b border-border/40 px-3 py-3 last:border-b-0"
      onLongPress={onLongPress}
      onPress={onPress}
    >
      <Text className="text-sm font-medium text-foreground" numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text className="mt-0.5 text-xs text-muted-foreground" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  );
}
