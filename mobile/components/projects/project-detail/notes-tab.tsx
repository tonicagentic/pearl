import { View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router } from "expo-router";

import { SourceHeader } from "@/components/entity-detail/source-header";
import {
  EmptyRow,
  LinkRow,
} from "@/components/projects/project-detail/shared";

export function ProjectNotesTab({
  notes,
  onAdd,
  onDetach,
  contentBottom,
  documentHref,
}: {
  readonly notes: readonly {
    readonly id: string;
    readonly title: string;
    readonly updatedAt: string;
  }[];
  readonly onAdd: () => void;
  readonly onDetach: (id: string) => void;
  readonly contentBottom: number;
  /** Same-stack document path for native push. */
  readonly documentHref: (noteId: string) => string;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <SourceHeader title="Documents" onAdd={onAdd} />
      <View className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/40">
        {notes.length === 0 ? (
          <EmptyRow text="No documents yet." />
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
                onPress={() => router.push(documentHref(note.id) as never)}
                onLongPress={() => onDetach(note.id)}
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
