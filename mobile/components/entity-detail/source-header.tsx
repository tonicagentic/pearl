import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";

/** Title + optional Add control above an entity-detail list. */
export function SourceHeader({
  title,
  onAdd,
  addLabel = "Add",
}: {
  readonly title: string;
  readonly onAdd?: () => void;
  readonly addLabel?: string;
}): ReactNode {
  return (
    <View className="mb-2 flex-row items-center justify-between">
      <SectionLabel>{title}</SectionLabel>
      {onAdd ? (
        <Pressable onPress={onAdd}>
          <Text variant="secondary" tone="muted">
            {addLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
