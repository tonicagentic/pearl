import {
  Button,
  Divider,
  Host,
  Menu,
  RNHostView,
} from "@expo/ui/swift-ui";
import { accessibilityLabel } from "@expo/ui/swift-ui/modifiers";
import * as Haptics from "expo-haptics";
import { View } from "react-native";

import { ProjectTitleLabel } from "@/components/projects/project-title-label";
import type { ProjectTitleMenuProps } from "./project-title-menu";

/** Native single-tap menu anchored to the centered project identity pill. */
export function ProjectTitleMenu({
  name,
  iconKey,
  color,
  onRename,
  onChangeIcon,
  onDelete,
}: ProjectTitleMenuProps) {
  const label = name.trim() || "Project";

  return (
    <Host matchContents style={{ backgroundColor: "transparent" }}>
      <Menu
        label={
          <RNHostView matchContents>
            <View
              onTouchStart={() => {
                void Haptics.impactAsync(
                  Haptics.ImpactFeedbackStyle.Light,
                ).catch(() => {});
              }}
            >
              <ProjectTitleLabel
                name={label}
                iconKey={iconKey}
                color={color}
              />
            </View>
          </RNHostView>
        }
        modifiers={[accessibilityLabel(`${label} actions`)]}
      >
        <Button
          label="Rename project"
          systemImage="pencil"
          onPress={onRename}
        />
        <Button
          label="Change icon"
          systemImage="paintpalette"
          onPress={onChangeIcon}
        />
        <Divider />
        <Button
          label="Delete project"
          systemImage="trash"
          role="destructive"
          onPress={onDelete}
        />
      </Menu>
    </Host>
  );
}
