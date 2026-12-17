import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, Share, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  BookmarkIcon,
  PencilIcon,
  ShareIcon,
  XIcon,
} from "@/components/ui/icons";

import { IconButton } from "@/components/ui/icon-button";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useActiveChat, useChatList } from "@/src/chat-context";
import {
  COMPOSER_MODELS,
  getModelSelection,
  subscribeModelSelection,
} from "@/src/model-selection";
import { usePinnedChats } from "@/src/pinned-chats";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { WORK_MODES } from "../../../lib/work-mode";

function modelLabel(key: string): string {
  return COMPOSER_MODELS.find((model) => model.key === key)?.label ?? "Auto";
}

/**
 * Session details: close, title, rename / pin / share, then the info rows
 * we can fill from the open thread.
 */
export function SessionDetailsSheet({
  open,
  onClose,
  onViewCost,
  onChangeProject,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onViewCost: () => void;
  readonly onChangeProject: () => void;
}) {
  const queryClient = useQueryClient();
  const {
    activeChatId,
    activeTitle,
    activeProjectId,
    activeWorkMode,
    setActiveProjectId,
  } = useActiveChat();
  const { deleteChat, renameChat, setChatProject } = useChatList();
  const { isPinned, togglePin } = usePinnedChats();
  const modelKey = useSyncExternalStore(
    subscribeModelSelection,
    getModelSelection,
    getModelSelection,
  );
  const [projectLabel, setProjectLabel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(activeTitle);

  useEffect(() => {
    if (!open) setEditing(false);
  }, [open]);

  useEffect(() => {
    if (!editing) setDraft(activeTitle);
  }, [activeTitle, editing]);

  useEffect(() => {
    if (!open || !activeProjectId) {
      setProjectLabel(null);
      return;
    }
    let cancelled = false;
    void queryClient
      .ensureQueryData({
        queryKey: queryKeys.projects,
        queryFn: fetchProjects,
        staleTime: DOMAIN_LIST_STALE_MS,
      })
      .then((projects) => {
        if (cancelled) return;
        setProjectLabel(
          projects.find((project) => project.id === activeProjectId)?.name ??
            "Project",
        );
      })
      .catch(() => {
        if (!cancelled) setProjectLabel("Project");
      });
    return () => {
      cancelled = true;
    };
  }, [activeProjectId, open, queryClient]);

  const title = activeTitle.trim() || "New chat";
  const pinned = activeChatId ? isPinned(activeChatId) : false;
  const runtime =
    WORK_MODES.find((mode) => mode.key === activeWorkMode)?.label ?? "Auto";

  const saveTitle = () => {
    const next = draft.replace(/\s+/g, " ").trim();
    setEditing(false);
    if (!activeChatId || !next || next === title) return;
    void renameChat(activeChatId, next).catch(() => {
      Alert.alert("Could not rename", "Check your connection and try again.");
    });
  };

  const shareTitle = () => {
    void Haptics.selectionAsync().catch(() => {});
    void Share.share({ message: title, title }).catch(() => {});
  };

  const handoff = (action: () => void) => {
    onClose();
    requestAnimationFrame(action);
  };

  const removeProject = () => {
    if (!activeChatId) return;
    void Haptics.selectionAsync().catch(() => {});
    setActiveProjectId(null);
    void setChatProject(activeChatId, null).catch(() => {
      Alert.alert(
        "Could not update project",
        "Check your connection and try again.",
      );
    });
  };

  const confirmDelete = () => {
    if (!activeChatId) return;
    const chatId = activeChatId;
    handoff(() => {
      Alert.alert("Delete thread?", "This cannot be undone.", [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteChat(chatId)
              .then(() => {
                void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
              })
              .catch(() => {
                Alert.alert(
                  "Could not delete",
                  "Check your connection and try again.",
                );
              });
          },
        },
      ]);
    });
  };

  return (
    <PlatformSheet open={open} onClose={onClose} snapPoints={["half"]}>
      <View className="pb-2">
        <IconButton
          icon={XIcon}
          iconSize={16}
          label="Close"
          onPress={onClose}
          shape="circle"
          size="md"
          variant="muted"
        />
        {editing ? (
          <View className="mt-4">
            <TextField
              autoFocus
              accessibilityLabel="Session title"
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={saveTitle}
              returnKeyType="done"
            />
          </View>
        ) : (
          <Text
            variant="title"
            className="mt-4 px-6 text-center"
            numberOfLines={3}
          >
            {title}
          </Text>
        )}

        <View className="mt-6 flex-row items-center justify-center gap-5">
          <RoundAction
            icon={PencilIcon}
            label="Rename"
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              if (editing) saveTitle();
              else setEditing(true);
            }}
          />
          <RoundAction
            icon={BookmarkIcon}
            label={pinned ? "Unpin" : "Pin"}
            selected={pinned}
            onPress={() => {
              if (!activeChatId) return;
              void Haptics.selectionAsync().catch(() => {});
              togglePin(activeChatId);
            }}
          />
          <RoundAction icon={ShareIcon} label="Share" onPress={shareTitle} />
        </View>

        <SectionLabel className="mb-1 mt-8">Info</SectionLabel>
        <InfoRow label="Model" value={modelLabel(modelKey)} />
        <InfoRow label="Runtime" value={runtime} />
        {projectLabel ? <InfoRow label="Project" value={projectLabel} /> : null}

        <View className="mt-4 gap-1">
          <ActionRow
            label={projectLabel ? "Change project" : "Add to project"}
            onPress={() => handoff(onChangeProject)}
          />
          {projectLabel ? (
            <ActionRow label="Remove from project" onPress={removeProject} />
          ) : null}
          <ActionRow
            label="View cost"
            onPress={() => handoff(onViewCost)}
          />
          <ActionRow label="Delete" destructive onPress={confirmDelete} />
        </View>
      </View>
    </PlatformSheet>
  );
}

function RoundAction({
  icon,
  label,
  onPress,
  selected = false,
}: {
  readonly icon: typeof PencilIcon;
  readonly label: string;
  readonly onPress: () => void;
  readonly selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        selected
          ? "size-14 items-center justify-center rounded-full bg-foreground active:opacity-80"
          : "bg-muted size-14 items-center justify-center rounded-full active:opacity-80"
      }
    >
      <Icon
        as={icon}
        size={20}
        className={selected ? "text-background" : "text-foreground"}
      />
    </Pressable>
  );
}

function InfoRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <View className="min-h-12 flex-row items-center justify-between gap-4 border-b border-border/70 py-3">
      <Text variant="body">{label}</Text>
      <Text
        variant="body"
        tone="muted"
        numberOfLines={1}
        className="shrink text-right"
      >
        {value}
      </Text>
    </View>
  );
}

function ActionRow({
  label,
  onPress,
  destructive = false,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 justify-center py-3 active:opacity-70"
    >
      <Text
        variant="body"
        className={destructive ? "text-destructive" : undefined}
      >
        {label}
      </Text>
    </Pressable>
  );
}
