import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenIcon,
  DownloadIcon,
  GitBranchIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react-native";
import * as Sharing from "expo-sharing";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { WikiIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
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
  createWikiPage,
  deleteWikiPage,
  downloadWikiExportZip,
  fetchWikiBootstrap,
  listWikiPages,
  restoreWikiPageFromTrash,
  type WikiPageMetaDto,
} from "@/src/wiki-client";
import { WikiTree } from "@/components/wiki/wiki-tree";

/** Wiki hub: nested pages, trash, create, and export. */
export function WikiScreen({
  leading = "drawer",
}: {
  readonly leading?: "drawer" | "back";
} = {}) {
  const queryClient = useQueryClient();
  const backgroundColor = usePearlScreenBackground();
  const { offline } = useNetworkStatus();
  const [trashMode, setTrashMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: trashMode ? queryKeys.wikiTrash : queryKeys.wiki,
    queryFn: async (): Promise<readonly WikiPageMetaDto[]> => {
      if (trashMode) return listWikiPages({ trash: true });
      const bootstrap = await fetchWikiBootstrap();
      return bootstrap.pages;
    },
    staleTime: 30_000,
  });

  const hasCachedPages = listQuery.data !== undefined;
  const pages = listQuery.data ?? [];
  const showOfflineEmpty = offline && !hasCachedPages && !listQuery.isFetching;
  const loadError =
    showQueryErrorBanner(offline, listQuery.error) && listQuery.error
      ? queryErrorMessage(listQuery.error, "Could not load wiki.")
      : null;

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
    await queryClient.invalidateQueries({ queryKey: queryKeys.wikiTrash });
  }, [queryClient]);

  const openPage = useCallback((id: string) => {
    router.push(`/wiki/${id}`);
  }, []);

  const createPage = useCallback(
    async (parentId: string | null) => {
      if (busy) return;
      setBusy(true);
      setActionError(null);
      try {
        const page = await createWikiPage({
          parentId,
          title: "Untitled",
          markdown: "",
        });
        await refresh();
        openPage(page.id);
      } catch (cause) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not create page.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, openPage, refresh],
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
            await deleteWikiPage(id);
            await refresh();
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
    [pages, refresh],
  );

  const restore = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      setActionError(null);
      try {
        const page = await restoreWikiPageFromTrash(id);
        setTrashMode(false);
        await refresh();
        openPage(page.id);
      } catch (cause) {
        setActionError(
          cause instanceof Error ? cause.message : "Could not restore page.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, openPage, refresh],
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
    !showOfflineEmpty &&
    !listQuery.isLoading &&
    hasCachedPages &&
    pages.length === 0;

  return (
    <ScreenChrome
      title={trashMode ? "Wiki trash" : "Wiki"}
      leading={leading}
      actions={[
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
          disabled: busy || trashMode,
        },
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
          <OfflineBanner compact className="px-1" />

          {!showEmptyWikiIntro ? (
            <Text variant="secondary" className="px-1">
              {trashMode
                ? "Restore pages you moved to trash."
                : "Personal documentation Pearl can read and propose updates for."}
            </Text>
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

          {!trashMode && !showEmptyWikiIntro ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New page"
              disabled={busy}
              onPress={() => void createPage(null)}
              className="min-h-11 flex-row items-center justify-center gap-2 rounded-xl bg-card px-3 active:opacity-80 disabled:opacity-50"
            >
              <Icon as={PlusIcon} className="size-4 text-foreground" />
              <Text variant="label">New page</Text>
            </Pressable>
          ) : null}

          {showOfflineEmpty ? (
            <ErrorState variant="offline" compact />
          ) : listQuery.isLoading && !hasCachedPages ? null : showEmptyWikiIntro ? (
            <HubEmptyState
              graphic={<WikiIllustration />}
              title="Your personal wiki"
              description="Structured markdown docs for notes, guides, and decisions you want to keep."
              points={[
                {
                  icon: GitBranchIcon,
                  text: "Organize pages into a clean nested tree with subpages.",
                },
                {
                  icon: BookOpenIcon,
                  text: "Write in markdown and export your full wiki as a zip anytime.",
                },
                {
                  icon: SparklesIcon,
                  text: "Pearl can read your pages for context and propose edits for review.",
                },
              ]}
              action={{
                label: "New page",
                onPress: () => void createPage(null),
              }}
            />
          ) : (
            <WikiTree
              pages={pages}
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
