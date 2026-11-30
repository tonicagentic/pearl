import { Alert, Pressable, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";

import { Text } from "@/components/ui/text";
import {
  EmptyRow,
  GoalRow,
} from "@/components/workspaces/project-detail/shared";
import type { ProjectGoalDto } from "@/src/projects-client";

export function ProjectGoalsTab({
  goals,
  onAdd,
  onToggle,
  onDelete,
  contentBottom,
}: {
  readonly goals: readonly ProjectGoalDto[];
  readonly onAdd: () => void;
  readonly onToggle: (goal: ProjectGoalDto) => void;
  readonly onDelete: (goal: ProjectGoalDto) => void;
  readonly contentBottom: number;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Goals
        </Text>
        <Pressable onPress={onAdd}>
          <Text className="text-sm text-muted-foreground">Add</Text>
        </Pressable>
      </View>
      <View className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/40">
        {goals.length === 0 ? (
          <EmptyRow text="No goals yet." />
        ) : (
          <LegendList
            className="flex-1"
            data={goals}
            keyExtractor={(goal) => goal.id}
            estimatedItemSize={56}
            recycleItems
            contentContainerStyle={{ paddingBottom: contentBottom }}
            contentInsetAdjustmentBehavior="automatic"
            renderItem={({ item: goal }) => (
              <GoalRow
                goal={goal}
                onDelete={() => {
                  Alert.alert("Delete goal?", goal.title, [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => onDelete(goal),
                    },
                  ]);
                }}
                onToggle={() => onToggle(goal)}
              />
            )}
          />
        )}
      </View>
    </View>
  );
}
