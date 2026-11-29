import { StyleSheet, View } from "react-native";
import { Button, Host, Menu, RNHostView } from "@expo/ui/swift-ui";
import { accessibilityLabel } from "@expo/ui/swift-ui/modifiers";
import * as Haptics from "expo-haptics";
import { PlusIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { usePearlCardBackground } from "@/src/navigation-theme";

const EDGE = 16;
const FAB_SIZE = 56;

/** List padding so rows clear the Add FAB. */
export const GOAL_ADD_FAB_CLEARANCE = FAB_SIZE + 28;

/** Bottom-right liquid-glass + that opens a native menu (update / task / note). */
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
  const insets = useSafeAreaInsets();
  const cardColor = usePearlCardBackground();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const restingPad = Math.max(insets.bottom, 12) + 4;

  if (hidden) return null;

  return (
    <View pointerEvents="box-none" style={styles.host}>
      <View style={[styles.fab, { bottom: restingPad, right: EDGE }]}>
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
                  <LiquidGlassShell
                    interactive
                    fallbackColor={cardColor}
                    style={styles.shell}
                    contentStyle={styles.content}
                  >
                    <Icon
                      as={PlusIcon}
                      size={26}
                      color={foregroundColor ?? "#111111"}
                    />
                  </LiquidGlassShell>
                </View>
              </RNHostView>
            }
            modifiers={[accessibilityLabel("Add")]}
          >
            <Button
              label="Add update"
              systemImage="text.badge.plus"
              onPress={onAddUpdate}
            />
            <Button
              label="Add task"
              systemImage="checklist"
              onPress={onAddTask}
            />
            <Button
              label="Add note"
              systemImage="note.text"
              onPress={onAddNote}
            />
          </Menu>
        </Host>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
  },
  fab: {
    position: "absolute",
  },
  shell: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
  },
  content: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
});
