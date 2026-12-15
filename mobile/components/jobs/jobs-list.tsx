import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { ChevronRightIcon, FolderIcon } from "@/components/ui/icons";

import {
  formatJobTimestamp,
  previewCopyForJob,
  type JobsListProps,
} from "@/components/jobs/jobs-list-types";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import {
  chatListPresence,
  chatPresenceAccessibilityLabel,
} from "@/src/chat-presence";
import type { ChatListItem } from "@/src/chats-client";

function presenceDotClass(item: ChatListItem): string | null {
  switch (chatListPresence(item)) {
    case "working":
      return "bg-emerald-500";
    case "waiting":
      return "bg-amber-500";
    case "unread":
      return "bg-blue-500";
    default:
      return null;
  }
}

/** Android / web fallback Jobs list (iOS uses native SwiftUI `jobs-list.ios.tsx`). */
export function JobsList({
  jobs,
  projectNames,
  contentBottom,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
  onRefresh,
  onOpenJob,
  actions,
}: JobsListProps) {
  const [pullRefreshing, setPullRefreshing] = useState(false);

  const handlePullRefresh = useCallback(() => {
    setPullRefreshing(true);
    void onRefresh().finally(() => {
      setPullRefreshing(false);
    });
  }, [onRefresh]);

  const [selected, openActionMenu] = useState<ChatListItem | null>(null);
  const choose = (action: (job: ChatListItem) => void) => {
    openActionMenu(null);
    if (selected) action(selected);
  };

  return (
    <>
    <PlatformSheet
      open={!!selected}
      title={selected?.title ?? "Job"}
      onClose={() => openActionMenu(null)}
      snapPoints={["half"]}
    >
      <View className="gap-2">
        <Button label="Rename" variant="secondary" onPress={() => choose(actions.onRename)} />
        <Button
          label={selected?.projectId ? "Move to project" : "Link to project"}
          variant="secondary"
          onPress={() => choose(actions.onMoveToProject)}
        />
        {selected?.projectId && (
          <Button label="Remove from project" variant="secondary" onPress={() => choose(actions.onRemoveFromProject)} />
        )}
        <Button label="Archive" variant="destructive" onPress={() => choose(actions.onArchive)} />
      </View>
    </PlatformSheet>
    <FlatList
      data={jobs}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{
        paddingBottom: contentBottom,
      }}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={pullRefreshing}
          onRefresh={handlePullRefresh}
        />
      }
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (hasNextPage && !isFetchingNextPage) {
          onLoadMore();
        }
      }}
      ItemSeparatorComponent={() => (
        <View
          className="bg-border/60"
          style={{
            height: StyleSheet.hairlineWidth,
            marginLeft: 32,
          }}
        />
      )}
      ListFooterComponent={
        isFetchingNextPage ? (
          <View className="py-4">
            <ActivityIndicator size="small" />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        const presence = chatListPresence(item);
        const dotClass = presenceDotClass(item);
        const timestamp = formatJobTimestamp(item.updatedAt);
        const preview = previewCopyForJob(item);
        const projectName = item.projectId
          ? (projectNames.get(item.projectId) ?? "Project")
          : null;

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${chatPresenceAccessibilityLabel(item.title, presence)}, ${preview}`}
            onPress={() => onOpenJob(item)}
            onLongPress={() => openActionMenu(item)}
            className="flex-row items-start gap-2.5 px-3 py-3 active:bg-muted/50"
          >
            <View className="mt-1.5 w-2.5 items-center justify-center">
              {dotClass ? (
                <View className={`size-2.5 rounded-full ${dotClass}`} />
              ) : null}
            </View>

            <View className="min-w-0 flex-1 pr-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text
                  variant="label"
                  numberOfLines={1}
                  className="text-foreground flex-1 text-[16px] font-semibold"
                >
                  {item.title}
                </Text>
                <View className="flex-row items-center gap-0.5">
                  {timestamp ? (
                    <Text
                      variant="secondary"
                      tone="muted"
                      className="text-[13px]"
                    >
                      {timestamp}
                    </Text>
                  ) : null}
                  <Icon
                    as={ChevronRightIcon}
                    size={15}
                    className="text-muted-foreground/60"
                  />
                </View>
              </View>
              <Text
                variant="secondary"
                tone="muted"
                numberOfLines={2}
                className="mt-0.5 text-[14px] leading-[19px]"
              >
                {preview}
              </Text>
              {projectName ? (
                <View className="mt-1 flex-row items-center gap-1">
                  <Icon
                    as={FolderIcon}
                    size={11}
                    className="text-muted-foreground"
                  />
                  <Text
                    variant="caption"
                    tone="muted"
                    numberOfLines={1}
                    className="text-[12px]"
                  >
                    {projectName}
                  </Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      }}
    />
    </>
  );
}
