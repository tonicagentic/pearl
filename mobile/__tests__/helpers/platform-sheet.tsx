import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export function PlatformSheet({ open, onClose, title, children }: {
  open: boolean; onClose: () => void; title?: string; children: ReactNode;
}) {
  if (!open) return null;
  return (
    <View>
      {title ? <Text accessibilityRole="header">{title}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} />
      {children}
    </View>
  );
}
