import { useCallback, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { TasksHubBody } from "@/components/tasks/tasks-hub-body";
import {
  TaskMagicPlusFab,
  TASK_MAGIC_PLUS_CLEARANCE,
} from "@/components/tasks/task-magic-plus-fab";
import { TaskQuickAddCard } from "@/components/tasks/task-quick-add-card";
import { useTasksActions } from "@/components/tasks/use-tasks-actions";

/** Tasks home: Quick Find, smart lists, Today preview, Magic Plus. */
export function TasksScreen({
  leading = "drawer",
  title = "Tasks",
  header,
  areaRootName,
  defaultAreaName,
}: {
  readonly leading?: "drawer" | "back";
  readonly title?: string;
  readonly header?: ReactNode;
  /** When set, only show tasks in this life-area subtree (e.g. Finances). */
  readonly areaRootName?: string;
  /** Area name for newly created tasks (defaults to Inbox via quick-add). */
  readonly defaultAreaName?: string;
} = {}) {
  const [composerOpen, setComposerOpen] = useState(false);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const { prependIssue } = useTasksActions();

  const openComposer = useCallback(() => setComposerOpen(true), []);

  return (
    <ScreenChrome title={title} leading={leading}>
      <View style={{ flex: 1, backgroundColor }}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="px-5 pt-1"
          contentContainerStyle={{ paddingBottom: TASK_MAGIC_PLUS_CLEARANCE }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
        >
          {header}
          <TasksHubBody
            areaRootName={areaRootName}
            defaultAreaName={defaultAreaName}
          />
        </ScrollView>

        <TaskMagicPlusFab
          hidden={composerOpen}
          onPress={openComposer}
        />
        <TaskQuickAddCard
          open={composerOpen}
          bucket="inbox"
          areaName={defaultAreaName}
          onClose={() => setComposerOpen(false)}
          onCreated={prependIssue}
        />
      </View>
    </ScreenChrome>
  );
}
