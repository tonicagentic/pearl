import { type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { CheckIcon } from "lucide-react-native";

import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { ProjectGoalDto } from "@/src/projects-client";

export { EmptyRow, LinkRow };

export function PropertyPill({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className="rounded-full border border-border/50 bg-muted px-3 py-1.5"
      onPress={onPress}
    >
      <Text className="text-sm font-medium text-foreground">{label}</Text>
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
        <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {title}
        </Text>
        <Pressable onPress={onAdd}>
          <Text className="text-sm text-muted-foreground">{addLabel}</Text>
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
          className={cn(
            "text-sm text-foreground",
            done ? "line-through text-muted-foreground" : undefined,
          )}
          numberOfLines={2}
        >
          {goal.title}
        </Text>
        {goal.targetDate ? (
          <Text className="mt-0.5 text-xs text-muted-foreground">
            Target {goal.targetDate}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}
