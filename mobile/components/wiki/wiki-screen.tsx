import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DownloadIcon,
  PlusIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import * as Sharing from "expo-sharing";

import { ScreenChrome, type ScreenChromeAction } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { WikiIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { deleteTempFileSafe } from "@/src/local-data-wipe";
import { useNetworkStatus } from "@/src/network-status";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import {
  downloadWikiExportZip,
  fetchWikiBootstrap,
  listWikiPages,
  type WikiPageMetaDto,
  type WikiPageKind,
} from "@/src/wiki-client";
import { newPage, setPageTrash } from "@/src/offline/wiki";
import { WikiTree } from "@/components/wiki/wiki-tree";

/** Instructions, trash, and export are hidden for now. */
const SHOW_WIKI_EXTRAS = false;

/** Wiki hub: nested pages, trash, create, and export. */
export function WikiScreen({
  leading = "drawer",
  onBack,
}: {
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const backgroundColor = usePearlScreenBackground();
  const { offline } = useNetworkStatus();
  const [trashMode, setTrashMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: trashMode ? queryKeys.wikiTrash : queryKeys.wiki,
    enabled: !offline,
    queryFn: async (source): Promise<readonly WikiPageMetaDto[]> => {
      if (trashMode) return listWikiPages({ ...source, trash: true });
      const bootstrap = await fetchWikiBootstrap(source);
      return bootstrap.pages;
    },
    staleTime: 30_000,
  });

  const hasCachedPages = listQuery.data !== undefined;
  const pages = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const showOfflineEmpty = offline && !hasCachedPages;
  const loadError =
    showQueryErrorBanner(offline, listQuery.error) && listQuery.error
      ? queryErrorMessage(listQuery.error, "Could not load wiki.")
      : null;

  const openPage = useCallback((id: string) => {
    router.push(`/wiki/${id}`);
  }, []);

  const createPage = useCallback(
    async (
      parentId: string | null,
      pageKind: WikiPageKind = "page",
    ) => {
      if (busy) return;
      setBusy(true);
      setActionError(null);
      try {
        const page = await newPage(
          queryClient,
          parentId,
          pageKind,
          pageKind === "instruction" ? "New instruction" : "Untitled",
        );
        openPage(page.id);
      } catch (cause) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not create page.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, openPage, queryClient],
  );

  const confirmDelete = useCallback(
    (id: string) => {
      const page = pages.find((row) => row.id === id);
      const title = page?.title ?? "this page";
      const run = () => {
        void (async () => {
          setBusy(true);
          setActionError(null);
          try {
            await setPageTrash(queryClient, id, false);
          } catch (cause) {
            setActionError(
              cause instanceof Error
                ? cause.message
                : "Could not move page to trash.",
            );
          } finally {
            setBusy(false);
          }
        })();
      };
      if (Platform.OS === "web") {
        if (
          typeof window !== "undefined" &&
          window.confirm(`Move “${title}” to trash?`)
        ) {
          run();
        }
        return;
      }
      Alert.alert("Move to trash?", title, [
        { text: "Cancel", style: "cancel" },
        { text: "Move to trash", style: "destructive", onPress: run },
      ]);
    },
    [pages, queryClient],
  );

  const restore = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      setActionError(null);
      try {
        await setPageTrash(queryClient, id, true);
        setTrashMode(false);
        openPage(id);
      } catch (cause) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not restore page.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, openPage, queryClient],
  );

  const exportZip = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    let tempUri: string | null = null;
    try {
      const { uri, name } = await downloadWikiExportZip();
      tempUri = uri;
      if (Platform.OS === "ios") {
        await Share.share({ url: uri, title: name });
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          dialogTitle: name,
          mimeType: "application/zip",
          UTI: "public.zip-archive",
        });
      } else {
        await Share.share({ url: uri, title: name });
      }
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not export wiki.",
      );
    } finally {
      if (tempUri) {
        deleteTempFileSafe(tempUri);
      }
      setBusy(false);
    }
  }, [busy]);

  const showEmptyWikiIntro =
    !trashMode &&
    !offline &&
    !loadError &&
    !listQuery.isLoading &&
    hasCachedPages &&
    pages.length === 0;

  const extraActions: readonly ScreenChromeAction[] = SHOW_WIKI_EXTRAS
    ? [
        {
          label: trashMode ? "Back to wiki" : "Trash",
          systemImage: "trash",
          icon: Trash2Icon,
          onPress: () => {
            setTrashMode((value) => !value);
            setActionError(null);
          },
        },
        {
          label: "Export",
          systemImage: "square.and.arrow.up",
          icon: DownloadIcon,
          onPress: () => void exportZip(),
          disabled: busy || offline || trashMode,
        },
      ]
    : [];

  return (
    <ScreenChrome
      title={trashMode ? "Wiki trash" : "Wiki"}
      leading={leading}
      onBack={onBack}
      actions={[
        ...extraActions,
        {
          label: "New page",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: () => void createPage(null),
          disabled: busy || trashMode,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <ScrollView
          contentContainerStyle={{
            flexGrow: showEmptyWikiIntro ? 1 : undefined,
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: hubListContentBottom({ withFab: false }),
            gap: 12,
          }}
        >
          {!showOfflineEmpty ? <OfflineBanner compact className="px-1" /> : null}

          {trashMode && pages.length > 0 ? (
            <Text variant="secondary" className="px-1">
              Restore pages you moved to trash.
            </Text>
          ) : null}

          {SHOW_WIKI_EXTRAS && !trashMode && hasCachedPages && !loadError ? (
            <SettingsCard>
              <View className="gap-3 px-4 py-4">
                <View className="gap-1">
                  <Text variant="label" weight="semibold">
                    Instructions for Pearl
                  </Text>
                  <Text variant="secondary" tone="muted" className="leading-5">
                    Keep reusable workflows and guidance here. Pearl can read
                    them when you ask.
                  </Text>
                </View>
                <Button
                  label="New instruction"
                  variant="secondary"
                  loading={busy}
                  onPress={() => void createPage(null, "instruction")}
                />
              </View>
            </SettingsCard>
          ) : null}

          {!showOfflineEmpty && listQuery.isLoading && pages.length === 0 ? (
            <ActivityIndicator />
          ) : null}

          {loadError || actionError ? (
            <RetryBanner
              message={actionError ?? loadError ?? "Could not load wiki."}
              onPress={() => {
                setActionError(null);
                void listQuery.refetch();
              }}
            />
          ) : null}

          {showOfflineEmpty ? (
            <ErrorState variant="offline" compact />
          ) : !hasCachedPages || (loadError && pages.length === 0) ? null : showEmptyWikiIntro ? (
            <HubEmptyState
              graphic={<WikiIllustration />}
              title="Your personal wiki"
              description="Organize notes, guides, and decisions into pages and subpages."
              action={{
                label: "New page",
                loading: busy,
                onPress: () => void createPage(null),
              }}
            />
          ) : (
            <WikiTree
              pages={pages}
              readOnly={busy}
              trashMode={trashMode}
              onSelect={openPage}
              onCreateChild={(parentId) => void createPage(parentId)}
              onDelete={confirmDelete}
              onRestore={(id) => void restore(id)}
            />
          )}
        </ScrollView>
      </View>
    </ScreenChrome>
  );
}
