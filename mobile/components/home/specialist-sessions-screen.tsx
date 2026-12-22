import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { router, Stack } from "expo-router";
import {
  MessageSquarePlusIcon,
  SettingsIcon,
  SparklesIcon,
  TrashIcon,
} from "@/components/ui/icons";

import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SpecialistSettingsSheet } from "@/components/home/specialist-settings-sheet";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { useNetworkStatus } from "@/src/network-status";
import { savedHistory, subscribeHistory } from "@/src/offline/history";
import { createChat, listChats, type ChatListItem } from "@/src/chats-client";
import { formatChatUpdatedAt } from "@/src/format-chat-updated-at";
import { tabOwnedHref } from "@/src/tab-owned-href";
import {
  builtinSpecialistBySlug,
  isBuiltinSpecialistSlug,
} from "../../../lib/builtin-specialists/catalog";
import type { SpecialistEntryFrom } from "@/src/overview-ui";

/**
 * Sessions for one Pearl built-in specialist (Coder, Researcher, …).
 * Many chats per slug — ChatGPT GPT–style. Always a stack push (home or
 * drawer Agents) so system back returns to the specialists list.
 */
export function SpecialistSessionsScreen({
  slug,
  entryFrom: _entryFrom,
}: {
  readonly slug: string;
  readonly entryFrom?: SpecialistEntryFrom;
}) {
  const insets = useSafeAreaInsets();
  const { selectChat } = useActiveChat();
  const { deleteChat } = useChatList();
  const { offline } = useNetworkStatus();
  const specialist = isBuiltinSpecialistSlug(slug)
    ? builtinSpecialistBySlug(slug)
    : null;
  const [chats, setChats] = useState<readonly ChatListItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const reload = useCallback(async () => {
    if (!specialist) return;
    if (offline) {
      setChats(savedHistory(specialist.slug));
      return;
    }
    setReloading(true);
    try {
      const page = await listChats(null, {
        builtinSpecialistKey: specialist.slug,
      });
      setChats(page.chats);
      setLoadError(null);
    } catch (cause) {
      setLoadError(
        cause instanceof Error ? cause.message : "Could not load sessions.",
      );
    } finally {
      setReloading(false);
    }
  }, [specialist, offline]);

  useEffect(() => {
    if (!specialist) return;
    if (offline) {
      const showSaved = () => {
        setChats(savedHistory(specialist.slug));
        setLoadError(null);
      };
      showSaved();
      return subscribeHistory(showSaved);
    }
    let cancelled = false;
    void listChats(null, { builtinSpecialistKey: specialist.slug })
      .then((page) => {
        if (cancelled) return;
        setChats(page.chats);
        setLoadError(null);
      })
      .catch((cause) => {
        if (cancelled) return;
        setLoadError(
          cause instanceof Error ? cause.message : "Could not load sessions.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [specialist, offline]);

  const openSpecialistChat = useCallback(
    async (chatId: string) => {
      const ok = await selectChat(chatId);
      if (!ok) return;
      // Push on the home stack so Back returns to this specialist's sessions —
      // not the empty Pearl home tab.
      router.navigate(tabOwnedHref("/") as never);
    },
    [selectChat],
  );

  const startNew = useCallback(async () => {
    if (!specialist || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const created = await createChat(undefined, undefined, undefined, {
        builtinSpecialistKey: specialist.slug,
        workMode: specialist.slug,
      });
      await openSpecialistChat(created.id);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not start a new chat.",
      );
    } finally {
      setBusy(false);
    }
  }, [busy, openSpecialistChat, specialist]);

  const confirmDelete = useCallback(
    (row: ChatListItem) => {
      if (!specialist) return;
      const title = row.title?.trim() || "this session";
      Alert.alert(
        `Delete ${specialist.label} session?`,
        `“${title}” will be removed. This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => {
              setDeletingId(row.id);
              void deleteChat(row.id)
                .then(() => {
                  setChats((current) =>
                    (current ?? []).filter((chat) => chat.id !== row.id),
                  );
                })
                .catch((cause) => {
                  setActionError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not delete session.",
                  );
                })
                .finally(() => setDeletingId(null));
            },
          },
        ],
      );
    },
    [deleteChat, specialist],
  );

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    if (!specialist) return [];
    return [
      {
        label: "Settings",
        systemImage: "gearshape",
        icon: SettingsIcon,
        onPress: () => setSettingsOpen(true),
      },
    ];
  }, [specialist]);

  if (!specialist) {
    return (
      <ScreenChrome title="Specialist" leading="back" wrapBody={false}>
        <View className="flex-1 items-center justify-center px-6">
          <Text variant="body" tone="muted">
            Unknown specialist.
          </Text>
        </View>
      </ScreenChrome>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: specialist.label }} />
      <ScreenChrome
        title={specialist.label}
        leading="back"
        wrapBody={false}
        actions={chromeActions}
      >
        <ScrollView
          className="flex-1 bg-background"
          contentContainerClassName="gap-4 px-4 pt-2"
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          }}
          contentInsetAdjustmentBehavior="automatic"
        >
          <Text variant="body" tone="muted">
            {specialist.description}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`New chat with ${specialist.label}`}
            disabled={busy}
            className="flex-row items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-3 active:opacity-80"
            onPress={() => void startNew()}
          >
            <Icon
              as={MessageSquarePlusIcon}
              className="size-4 text-foreground"
            />
            <Text variant="label" weight="semibold">
              {busy ? "Starting…" : `New chat with ${specialist.label}`}
            </Text>
          </Pressable>

          {actionError ? (
            <Text variant="secondary" tone="destructive">
              {actionError}
            </Text>
          ) : null}

          {chats !== null && loadError ? (
            <RetryBanner message={loadError} onPress={() => void reload()} />
          ) : null}

          <View className="gap-1">
            <Text variant="label" weight="semibold">
              {specialist.label} sessions
            </Text>
            {chats === null && loadError ? (
              <ErrorState
                compact
                title="Could not load sessions"
                message={loadError}
                onRetry={() => void reload()}
                retrying={reloading}
                className="mt-2"
              />
            ) : chats === null ? (
              <ActivityIndicator className="mt-3" />
            ) : chats.length === 0 ? (
              <Text variant="body" tone="muted" className="mt-2">
                No chats yet. Start one to talk with {specialist.label}.
              </Text>
            ) : (
              chats.map((row) => {
                const sessionTitle = row.title?.trim() || "New chat";
                const deleting = deletingId === row.id;
                return (
                  <View
                    key={row.id}
                    className="flex-row items-center border-b border-border/40"
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${specialist.label} session: ${sessionTitle}`}
                      className="min-w-0 flex-1 flex-row items-center gap-3 py-3 active:opacity-80"
                      disabled={deleting}
                      onPress={() => void openSpecialistChat(row.id)}
                      onLongPress={() => confirmDelete(row)}
                    >
                      <View className="size-10 items-center justify-center rounded-[10px] bg-muted">
                        <Icon
                          as={SparklesIcon}
                          className="size-4 text-muted-foreground"
                        />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text variant="label" numberOfLines={2}>
                          {sessionTitle}
                        </Text>
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {specialist.label} · {formatChatUpdatedAt(row.updatedAt)}
                        </Text>
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${specialist.label} session: ${sessionTitle}`}
                      hitSlop={8}
                      className="size-10 items-center justify-center rounded-full active:opacity-80"
                      disabled={deleting}
                      onPress={() => confirmDelete(row)}
                    >
                      {deleting ? (
                        <ActivityIndicator />
                      ) : (
                        <Icon
                          as={TrashIcon}
                          className="size-4 text-muted-foreground"
                        />
                      )}
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </ScreenChrome>
      <SpecialistSettingsSheet
        open={settingsOpen}
        slug={specialist.slug}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
