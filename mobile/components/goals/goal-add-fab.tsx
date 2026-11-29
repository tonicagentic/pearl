import {
  LIQUID_GLASS_ADD_FAB_CLEARANCE,
  LiquidGlassAddFab,
} from "@/components/ui/liquid-glass-add-fab";

/** List padding so rows clear the Add FAB. */
export const GOAL_ADD_FAB_CLEARANCE = LIQUID_GLASS_ADD_FAB_CLEARANCE;

/** Goal detail Add FAB: update / task / note. */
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
    <LiquidGlassAddFab
      hidden={hidden}
      items={[
        {
          label: "Add update",
          systemImage: "text.badge.plus",
          onPress: onAddUpdate,
        },
        {
          label: "Add task",
          systemImage: "checklist",
          onPress: onAddTask,
        },
        {
          label: "Add note",
          systemImage: "note.text",
          onPress: onAddNote,
        },
      ]}
    />
  );
}
