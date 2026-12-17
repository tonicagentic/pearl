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
  type JobsListSection,
} from "@/components/jobs/jobs-list-types";
import { SectionLabel } from "@/components/ui/section-label";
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

type ListRow =
  | {
      readonly kind: "header";
      readonly id: string;
      readonly title: string;
      readonly icon?: "folder";
    }
  | { readonly kind: "job"; readonly job: ChatListItem };

function rowsForSections(sections: readonly JobsListSection[]): readonly ListRow[] {
  const rows: ListRow[] = [];
  for (const section of sections) {
    if (section.jobs.length === 0) continue;
    if (section.title) {
      rows.push({
        kind: "header",
        id: `header:${section.id}`,
        title: section.title,
        icon: section.icon,
      });
    }
    for (const job of section.jobs) {
      rows.push({ kind: "job", job });
    }
  }
  return rows;
}

/** Android / web fallback Jobs list (iOS uses native SwiftUI `jobs-list.ios.tsx`). */
export function JobsList({
  jobs,
  sections,
  showProjectChip = true,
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
  const rows: readonly ListRow[] = sections
    ? rowsForSections(sections)
    : jobs.map((job) => ({ kind: "job", job }));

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
      data={rows}
      keyExtractor={(item) => (item.kind === "header" ? item.id : item.job.id)}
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
      ItemSeparatorComponent={({ leadingItem, trailingItem }) =>
        leadingItem?.kind === "header" || trailingItem?.kind === "header" ? null : (
          <View
            className="bg-border/60"
            style={{
              height: StyleSheet.hairlineWidth,
              marginLeft: 32,
            }}
          />
        )
      }
      ListFooterComponent={
        isFetchingNextPage ? (
          <View className="py-4">
            <ActivityIndicator size="small" />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        if (item.kind === "header") {
          return (
            <View className="flex-row items-center gap-2 px-4 pb-1 pt-5">
              {item.icon === "folder" ? (
                <Icon as={FolderIcon} size={14} className="text-muted-foreground" />
              ) : null}
              <SectionLabel>{item.title}</SectionLabel>
            </View>
          );
        }
        const job = item.job;
        const presence = chatListPresence(job);
        const dotClass = presenceDotClass(job);
        const timestamp = formatJobTimestamp(job.updatedAt);
        const preview = previewCopyForJob(job);
        const projectName =
          showProjectChip && job.projectId
            ? (projectNames.get(job.projectId) ?? "Project")
            : null;

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${chatPresenceAccessibilityLabel(job.title, presence)}, ${preview}`}
            onPress={() => onOpenJob(job)}
            onLongPress={() => openActionMenu(job)}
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
                  {job.title}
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
