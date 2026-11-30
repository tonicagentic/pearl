import { View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router } from "expo-router";

import { SourceHeader } from "@/components/entity-detail/source-header";
import {
  EmptyRow,
  LinkRow,
} from "@/components/workspaces/project-detail/shared";

export function ProjectNotesTab({
  projectId,
  notes,
  onAdd,
  contentBottom,
}: {
  readonly projectId: string;
  readonly notes: readonly {
    readonly id: string;
    readonly title: string;
    readonly updatedAt: string;
  }[];
  readonly onAdd: () => void;
  readonly contentBottom: number;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <SourceHeader title="Notes" onAdd={onAdd} />
      <View className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/40">
        {notes.length === 0 ? (
          <EmptyRow text="No notes yet." />
        ) : (
          <LegendList
            className="flex-1"
            data={notes}
            keyExtractor={(note) => note.id}
            estimatedItemSize={56}
            recycleItems
            contentContainerStyle={{ paddingBottom: contentBottom }}
            contentInsetAdjustmentBehavior="automatic"
            renderItem={({ item: note }) => (
              <LinkRow
                onPress={() =>
                  router.push({
                    pathname: "/notes/[id]",
                    params: {
                      id: note.id,
                      returnTo: `/workspaces/projects/${encodeURIComponent(projectId)}`,
                    },
                  })
                }
                subtitle={new Date(note.updatedAt).toLocaleDateString()}
                title={note.title}
              />
            )}
          />
        )}
      </View>
    </View>
  );
}
