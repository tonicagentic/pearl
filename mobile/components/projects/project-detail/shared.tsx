import { type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { CheckIcon } from "lucide-react-native";

import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { ProjectGoalDto } from "@/src/projects-client";

export { EmptyRow, LinkRow };

export function PropertyPill({
  label,
  onPress,
  icon,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly icon?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className="flex-row items-center gap-1.5 rounded-full border border-border/50 bg-muted px-3 py-1.5"
      onPress={onPress}
    >
      {icon ? <View className="items-center justify-center">{icon}</View> : null}
      <Text variant="secondary" weight="medium" tone="default">
        {label}
      </Text>
    </Pressable>
  );
}

export function SourceSection({
  title,
  onAdd,
  addLabel = "Add",
  children,
}: {
  readonly title: string;
  readonly onAdd: () => void;
  readonly addLabel?: string;
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <SectionLabel>{title}</SectionLabel>
        <Pressable onPress={onAdd}>
          <Text variant="secondary" tone="muted">
            {addLabel}
          </Text>
        </Pressable>
      </View>
      <View className="overflow-hidden rounded-xl border border-border/40">
        {children}
      </View>
    </View>
  );
}

export function GoalRow({
  goal,
  onToggle,
  onDelete,
}: {
  readonly goal: ProjectGoalDto;
  readonly onToggle: () => void;
  readonly onDelete: () => void;
}) {
  const done = goal.status === "done";
  return (
    <View className="flex-row items-center gap-3 border-b border-border/40 px-3 py-3 last:border-b-0">
      <Pressable
        accessibilityLabel={done ? "Mark active" : "Mark done"}
        className={cn(
          "h-7 w-7 items-center justify-center rounded-full border",
          done ? "border-border bg-muted" : "border-foreground/30",
        )}
        onPress={onToggle}
      >
        {done ? (
          <Icon as={CheckIcon} className="size-4 text-foreground" />
        ) : null}
      </Pressable>
      <Pressable
        className="min-w-0 flex-1"
        onLongPress={onDelete}
        onPress={() =>
          router.push(`/goals/${encodeURIComponent(goal.id)}`)
        }
      >
        <Text
          variant="body"
          tone={done ? "muted" : "default"}
          className={done ? "line-through" : undefined}
          numberOfLines={2}
        >
          {goal.title}
        </Text>
        {goal.targetDate ? (
          <Text variant="caption" tone="muted" className="mt-0.5">
            Target {goal.targetDate}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}
