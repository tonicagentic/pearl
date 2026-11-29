import { Alert } from "react-native";

import {
  TASK_MAGIC_PLUS_CLEARANCE,
  TaskMagicPlusFab,
} from "@/components/tasks/task-magic-plus-fab";

/** List padding so rows clear the Add FAB. */
export const GOAL_ADD_FAB_CLEARANCE = TASK_MAGIC_PLUS_CLEARANCE;

/**
 * Android / default: glass + opens an action sheet for update / task / note.
 * iOS uses the native Menu implementation in `goal-add-fab.ios.tsx`.
 */
export function GoalAddFab({
  onAddUpdate,
  onAddTask,
  onAddNote,
  hidden = false,
}: {
  readonly onAddUpdate: () => void;
  readonly onAddTask: () => void;
  readonly onAddNote: () => void;
  readonly hidden?: boolean;
}) {
  return (
    <TaskMagicPlusFab
      hidden={hidden}
      accessibilityLabel="Add"
      onPress={() => {
        Alert.alert("New", undefined, [
          { text: "Add update", onPress: onAddUpdate },
          { text: "Add task", onPress: onAddTask },
          { text: "Add note", onPress: onAddNote },
          { text: "Cancel", style: "cancel" },
        ]);
      }}
    />
  );
}
