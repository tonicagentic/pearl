import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable } from "react-native";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import { fetchAllNotes } from "@/src/notes-client";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { linkNote } from "@/src/offline/workspace-cache";
import { queryKeys } from "@/src/query-client";

export function AttachNoteSheet({
  onClose, onCreate, projectId, projectName, goalId, linked,
}: {
  onClose: () => void;
  onCreate: () => void;
  projectId: string | null;
  projectName: string | null;
  goalId?: string;
  linked: readonly { id: string }[];
}) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const notes = useQuery({ queryKey: queryKeys.notes, queryFn: fetchAllNotes, enabled: !offline });
  const ids = new Set(linked.map((row) => row.id));
  const choices = notes.data?.filter((row) => !ids.has(row.id));
  return (
    <PlatformSheet open onClose={onClose} title="Add document" snapPoints={["half", "full"]}>
      <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => {
        onClose();
        onCreate();
      }}>
        <Text>New document</Text>
      </Pressable>
      <Text variant="secondary" tone="muted">
        {choices?.length ? "Attach existing" : notes.isLoading ? "Loading documents…" :
          offline ? "No other documents saved on this device." : notes.error?.message ?? "No other documents."}
      </Text>
      {choices?.map((note) => (
        <Pressable key={note.id} accessibilityRole="button" className="min-h-11 justify-center" onPress={() => {
          linkNote(client, enqueueMutation, note, {
            ...(projectId ? { projectId, projectName } : {}),
            ...(goalId ? { goalId } : {}),
          });
          onClose();
        }}>
          <Text numberOfLines={1}>{note.title || "Untitled"}</Text>
        </Pressable>
      ))}
    </PlatformSheet>
  );
}
