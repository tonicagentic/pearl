import { Alert } from "react-native";

import {
  TASK_MAGIC_PLUS_CLEARANCE,
  TaskMagicPlusFab,
} from "@/components/tasks/task-magic-plus-fab";

/** List padding so rows clear the Add FAB. */
export const LIQUID_GLASS_ADD_FAB_CLEARANCE = TASK_MAGIC_PLUS_CLEARANCE;

export type LiquidGlassAddFabItem = {
  readonly label: string;
  readonly systemImage: string;
  readonly onPress: () => void;
};

/**
 * Android / default: glass + opens an action sheet for the provided items.
 * iOS uses the native Menu implementation in `liquid-glass-add-fab.ios.tsx`.
 */
export function LiquidGlassAddFab({
  items,
  hidden = false,
  accessibilityName = "Add",
}: {
  readonly items: readonly LiquidGlassAddFabItem[];
  readonly hidden?: boolean;
  readonly accessibilityName?: string;
}) {
  if (hidden || items.length === 0) return null;

  return (
    <TaskMagicPlusFab
      hidden={hidden}
      accessibilityLabel={accessibilityName}
      onPress={() => {
        Alert.alert("New", undefined, [
          ...items.map((item) => ({
            text: item.label,
            onPress: item.onPress,
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      }}
    />
  );
}
