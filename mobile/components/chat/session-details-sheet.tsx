import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, Share, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  BookmarkIcon,
  CheckIcon,
  CoinsIcon,
  CpuIcon,
  FolderIcon,
  PencilIcon,
  ShareIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
  type LucideIcon,
} from "@/components/ui/icons";

import { IconButton } from "@/components/ui/icon-button";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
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
 * Session details: title and close, rename / pin / share, then the open
 * thread's settings and actions.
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
  const workMode =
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
    <PlatformSheet open={open} onClose={onClose} fitContent>
      <View className="gap-4 pt-4">
        <View className="min-h-9 flex-row items-center gap-3 px-1">
          {editing ? (
            <View className="min-w-0 flex-1">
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
              accessibilityRole="header"
              variant="title"
              className="min-w-0 flex-1"
              numberOfLines={2}
            >
              {title}
            </Text>
          )}
          <IconButton
            icon={XIcon}
            iconSize={16}
            label="Close"
            onPress={onClose}
            shape="circle"
            size="sm"
            variant="muted"
          />
        </View>

        <View className="flex-row gap-2">
          <QuickAction
            icon={editing ? CheckIcon : PencilIcon}
            label={editing ? "Save" : "Rename"}
            selected={editing}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              if (editing) saveTitle();
              else setEditing(true);
            }}
          />
          <QuickAction
            icon={BookmarkIcon}
            label={pinned ? "Pinned" : "Pin"}
            accessibilityLabel={pinned ? "Unpin" : "Pin"}
            selected={pinned}
            onPress={() => {
              if (!activeChatId) return;
              void Haptics.selectionAsync().catch(() => {});
              togglePin(activeChatId);
            }}
          />
          <QuickAction icon={ShareIcon} label="Share" onPress={shareTitle} />
        </View>

        <SettingsCard>
          <SettingsRow
            icon={<RowIcon icon={CpuIcon} />}
            label="Model"
            detail={modelLabel(modelKey)}
            showSeparator
          />
          <SettingsRow
            icon={<RowIcon icon={SparklesIcon} />}
            label="Work mode"
            detail={workMode}
            showSeparator
          />
          <SettingsRow
            icon={<RowIcon icon={FolderIcon} />}
            label="Project"
            detail={projectLabel ?? "Add"}
            accessibilityLabel={
              projectLabel ? "Change project" : "Add to project"
            }
            onPress={() => handoff(onChangeProject)}
            showSeparator
          />
          {projectLabel ? (
            <SettingsRow
              icon={<RowIcon icon={XIcon} />}
              label="Remove from project"
              trailing={<View />}
              onPress={removeProject}
              showSeparator
            />
          ) : null}
          <SettingsRow
            icon={<RowIcon icon={CoinsIcon} />}
            label="View cost"
            onPress={() => handoff(onViewCost)}
          />
        </SettingsCard>

        <SettingsCard>
          <SettingsRow
            icon={<Icon as={Trash2Icon} className="size-5 text-destructive" />}
            label="Delete"
            labelDestructive
            onPress={confirmDelete}
          />
        </SettingsCard>
      </View>
    </PlatformSheet>
  );
}

function RowIcon({ icon }: { readonly icon: LucideIcon }) {
  return <Icon as={icon} className="size-5 text-foreground" />;
}

function QuickAction({
  icon,
  label,
  accessibilityLabel,
  onPress,
  selected = false,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
  readonly selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        selected
          ? "min-h-16 flex-1 items-center justify-center gap-1.5 rounded-[16px] bg-foreground py-3 active:opacity-80"
          : "min-h-16 flex-1 items-center justify-center gap-1.5 rounded-[16px] bg-muted py-3 active:opacity-80"
      }
    >
      <Icon
        as={icon}
        size={19}
        className={selected ? "text-background" : "text-foreground"}
      />
      <Text
        variant="secondary"
        weight="medium"
        tone="default"
        numberOfLines={1}
        className={selected ? "text-background" : undefined}
      >
        {label}
      </Text>
    </Pressable>
  );
}
