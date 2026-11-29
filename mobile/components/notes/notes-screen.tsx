import { useCallback, useState } from "react";
import { ScrollView, View } from "react-native";
import { router } from "expo-router";
import { PlusIcon } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { NotesHubBody } from "@/components/notes/notes-hub-body";
import { createNoteRequest } from "@/src/notes-client";
import { queryKeys } from "@/src/query-client";

/** Notes hub: all notes by updatedAt with optional project filing. */
export function NotesScreen() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const createNote = useCallback(() => {
    if (creating) return;
    setCreating(true);
    void createNoteRequest()
      .then((created) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        router.push(`/notes/${encodeURIComponent(created.id)}`);
      })
      .catch(() => {
        /* NotesHubBody surfaces load errors; create failure is rare here. */
      })
      .finally(() => setCreating(false));
  }, [creating, queryClient]);

  return (
    <ScreenChrome
      title="Notes"
      leading="drawer"
      actions={[
        {
          label: "New note",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: createNote,
          disabled: creating,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="px-5 pt-0"
          contentContainerStyle={{ paddingBottom: 24 }}
          contentInsetAdjustmentBehavior="automatic"
        >
          <NotesHubBody />
        </ScrollView>
      </View>
    </ScreenChrome>
  );
}
