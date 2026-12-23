import { Alert } from "react-native";

import { ProjectTitleLabel } from "@/components/projects/project-title-label";
import type { ProjectLabelColor } from "@/src/projects-client";

export type ProjectTitleMenuProps = {
  readonly name: string;
  readonly iconKey?: string | null;
  readonly color?: ProjectLabelColor | null;
  readonly onRename: () => void;
  readonly onChangeIcon: () => void;
  readonly onDelete: () => void;
};

/** Android/web fallback for the centered project identity menu. */
export function ProjectTitleMenu({
  name,
  iconKey,
  color,
  onRename,
  onChangeIcon,
  onDelete,
}: ProjectTitleMenuProps) {
  const label = name.trim() || "Project";
  const openMenu = () => {
    Alert.alert(label, undefined, [
      { text: "Rename project", onPress: onRename },
      { text: "Change icon", onPress: onChangeIcon },
      { text: "Delete project", style: "destructive", onPress: onDelete },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <ProjectTitleLabel
      name={label}
      iconKey={iconKey}
      color={color}
      onPress={openMenu}
    />
  );
}
