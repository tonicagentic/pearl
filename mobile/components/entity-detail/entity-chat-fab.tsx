import { SquarePenIcon } from "lucide-react-native";

import { TaskMagicPlusFab } from "@/components/tasks/task-magic-plus-fab";

/** Bottom-right liquid-glass compose FAB for project/goal detail hubs. */
export function EntityChatFab({
  onPress,
  hidden = false,
  disabled = false,
}: {
  readonly onPress: () => void;
  readonly hidden?: boolean;
  readonly disabled?: boolean;
}) {
  if (disabled) return null;
  return (
    <TaskMagicPlusFab
      hidden={hidden}
      accessibilityLabel="New chat"
      icon={SquarePenIcon}
      onPress={onPress}
    />
  );
}
