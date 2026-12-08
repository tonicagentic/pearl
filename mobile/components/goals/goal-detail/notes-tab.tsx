import { View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router } from "expo-router";

import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { SourceHeader } from "@/components/entity-detail/source-header";
import type { GoalNoteSummaryDto } from "@/src/goals-client";

export function GoalNotesTab({
  notes,
  returnTo,
  onAdd,
  onDelete,
  contentBottom,
}: {
  readonly notes: readonly GoalNoteSummaryDto[];
  /** Stack path that opened this goal, so the note pops back onto it. */
  readonly returnTo: string;
  readonly onAdd: () => void;
  readonly onDelete: (note: GoalNoteSummaryDto) => void;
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
                      returnTo,
                    },
                  })
                }
                onLongPress={() => onDelete(note)}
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
