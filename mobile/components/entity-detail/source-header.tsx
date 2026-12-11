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
        <Pressable accessibilityRole="button" onPress={onAdd}>
          <Text variant="secondary" tone="muted">
            {addLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Section header + rounded hairline card wrapper for entity-detail sources. */
export function SourceSection({
  title,
  onAdd,
  addLabel = "Add",
  children,
}: {
  readonly title: string;
  readonly onAdd?: () => void;
  readonly addLabel?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <View>
      <SourceHeader title={title} onAdd={onAdd} addLabel={addLabel} />
      <View className="overflow-hidden rounded-xl border border-border/40">
        {children}
      </View>
    </View>
  );
}
