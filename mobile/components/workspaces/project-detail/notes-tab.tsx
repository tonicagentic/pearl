import { Pressable, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router } from "expo-router";

import { Text } from "@/components/ui/text";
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
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Notes
        </Text>
        <Pressable onPress={onAdd}>
          <Text className="text-sm text-muted-foreground">Add</Text>
        </Pressable>
      </View>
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
