import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import { Alert, Keyboard, Pressable, ScrollView, Share, View, useWindowDimensions } from "react-native";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import {
  ChevronDownIcon, DownloadIcon, FilePlusIcon, FolderIcon, FolderOpenIcon,
  FolderTreeIcon, LayoutGridIcon, ListFilterIcon, ListIcon, PencilIcon,
  SearchXIcon, ShareIcon, TrashIcon, XIcon,
} from "@/components/ui/icons";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import {
  artifactOfflineState, deleteArtifact, isTextArtifact, keepArtifactOffline,
  listArtifacts, previewArtifact, shareArtifact, type ArtifactsPayload, type ArtifactDto,
} from "@/src/artifacts-client";
import { fetchAllGoals } from "@/src/goals-client";
import { useNetworkStatus } from "@/src/network-status";
import { fetchAllNotes, type NoteDto } from "@/src/notes-client";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { hasStore } from "@/src/offline/store";
import { readNote } from "@/src/offline/workspace";
import { createNote, deleteNote } from "@/src/offline/workspace-cache";
import { fetchProjects } from "@/src/projects-client";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import {
  browserEntries, folderPath, visibleEntries,
  type BrowserEntry, type FileFolders, type FileSort,
} from "./file-browser";
import { FileBrowserRow, type ThumbnailView } from "./file-browser-row";
import { FilterSheet, FolderNameSheet, MoveSheet, useFileMenu } from "./file-browser-sheets";
import { fileFilterLabel, libraryEmptyCopy, scopeFilterLabel, type FileFilter, type ScopeFilter } from "./library-format";
import { LibraryImageViewer, measureViewerOrigin, type ViewerOrigin } from "./library-image-viewer";
import { LibraryUpload } from "./library-upload";

const staleTime = 60_000;
const keyFor = (row: BrowserEntry) => `${row.kind}:${row.id}`;

type Sheet =
  | { type: "filter" }
  | { type: "name"; folder?: Extract<BrowserEntry, { kind: "folder" }> }
  | { type: "move"; row: BrowserEntry };

function openDocument(id: string, compose = false) {
  router.push({ pathname: "/notes/[id]", params: { id, ...(compose ? { compose: "1" } : {}) } });
}

export function LibraryHubBody({
  model, folderId, initialItem, initialKind, initialGrid, initialSort,
}: {
  model: FileFolders;
  folderId: string | null;
  initialItem?: string;
  initialKind: FileFilter;
  initialGrid: boolean;
  initialSort: FileSort;
}) {
  const client = useQueryClient();
  const { enqueueMutation } = useOfflineSyncStatus();
  const { offline } = useNetworkStatus();
  const { width } = useWindowDimensions();
  const { showMenu, menuSheet } = useFileMenu();
  const list = useRef<LegendListRef>(null);
  const [grid, setGrid] = useState(initialGrid);
  const [sort, setSort] = useState(initialSort);
  const [filter, setFilter] = useState(initialKind);
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewer, setViewer] = useState<{
    images: ArtifactDto[]; index: number; origin: ViewerOrigin | null;
  } | null>(null);
  const closeViewer = useCallback(() => setViewer(null), []);

  const files = useQuery({ queryKey: queryKeys.library, queryFn: listArtifacts, staleTime });
  const notes = useQuery({ queryKey: queryKeys.notes, queryFn: fetchAllNotes, staleTime });
  const projects = useQuery({ queryKey: queryKeys.projects, queryFn: fetchProjects, staleTime });
  const goals = useQuery({ queryKey: queryKeys.goals, queryFn: fetchAllGoals, staleTime });
  const projectOptions = useMemo(() => {
    const names = new Map(files.data?.projectLinks.map((link) => [link.projectId, link.projectName]));
    for (const project of projects.data ?? []) names.set(project.id, project.name);
    return [...names].map(([projectId, projectName]) => ({ projectId, projectName }))
      .sort((a, b) => a.projectName.localeCompare(b.projectName));
  }, [files.data, projects.data]);
  const goalOptions = useMemo(() => (goals.data ?? [])
    .map(({ id, title, projectId }) => ({ goalId: id, title, projectId }))
    .sort((a, b) => a.title.localeCompare(b.title)), [goals.data]);
  const goalProjectId = typeof scope === "object" && "goalId" in scope
    ? goalOptions.find((goal) => goal.goalId === scope.goalId)?.projectId
    : null;

  const { folders, folderFor } = model;
  const byId = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);
  const entries = useMemo(
    () => browserEntries(folders, folderFor, notes.data ?? [], files.data),
    [folders, folderFor, notes.data, files.data],
  );
  const { rows, acrossFolders } = useMemo(() => visibleEntries(entries, {
    folderId, query, filter, scope, goalProjectId, sort, initialItem,
  }), [entries, folderId, query, filter, scope, goalProjectId, sort, initialItem]);
  const filtered = filter !== "all" || scope !== "all";
  const filterLabel = fileFilterLabel(filter, scope, scopeFilterLabel(scope, projectOptions, goalOptions));
  const missingFolder = !!folderId && !byId.has(folderId);
  const loadError = model.error ?? files.error ?? notes.error ?? projects.error ?? goals.error;
  const showError = showQueryErrorBanner(offline, loadError);
  const pending = !offline && (
    (filter !== "notes" && files.isPending) ||
    ((filter === "notes" || filter === "all") && notes.isPending));
  const offlineEmpty = offline && !entries.length && !files.data && !notes.data;

  function resetScroll() {
    void list.current?.scrollToOffset({ offset: 0, animated: false });
  }
  function clearFilters() {
    setFilter("all");
    setScope("all");
    setSearch("");
    resetScroll();
  }
  function retry() {
    void model.refetch();
    void files.refetch();
    void notes.refetch();
    void projects.refetch();
    void goals.refetch();
  }

  async function run(row: BrowserEntry, failure: string, action: () => Promise<unknown>) {
    setBusy(keyFor(row));
    try {
      await action();
    } catch (cause) {
      Alert.alert(failure, queryErrorMessage(cause, "Try again."));
    } finally {
      setBusy((key) => key === keyFor(row) ? null : key);
    }
  }

  async function newDocument() {
    if (creating) return;
    setCreating(true);
    try {
      const created = await createNote(client, enqueueMutation, typeof scope === "object" ? scope : {});
      try {
        if (folderId) await model.move("note", created.id, folderId);
      } catch (cause) {
        Alert.alert("Document created in Files", queryErrorMessage(cause, "Could not move it to this folder."));
      }
      openDocument(created.id, true);
    } catch (cause) {
      Alert.alert("Could not create document", queryErrorMessage(cause, "Try again."));
    } finally {
      setCreating(false);
    }
  }

  function openFolder(id: string | null) {
    // One native stack entry per folder keeps the parent's scroll and search intact.
    if (id === folderId) {
      clearFilters();
      return;
    }
    if (!id) {
      router.navigate("/library");
      return;
    }
    router.push({ pathname: "/library/folder/[folder]", params: { folder: id, view: grid ? "grid" : "list", sort } });
  }

  function open(row: BrowserEntry, thumbnail: ThumbnailView | null) {
    Keyboard.dismiss();
    if (row.kind === "folder") {
      openFolder(row.id);
    } else if (row.kind === "note") {
      openDocument(row.id);
    } else if (row.artifact.kind === "image") {
      const images = rows.flatMap((entry) =>
        entry.kind === "artifact" && entry.artifact.kind === "image" ? [entry.artifact] : []);
      const index = images.findIndex((image) => image.pathname === row.id);
      if (index >= 0) {
        void measureViewerOrigin(thumbnail).then((origin) => setViewer({ images, index, origin }));
      }
    } else if (isTextArtifact(row.name) && isEditableCanvasPath(row.name)) {
      router.push({ pathname: "/library/file", params: { pathname: row.id } });
    } else {
      void run(row, "Could not preview file", () => previewArtifact(row.artifact));
    }
  }

  async function share(row: BrowserEntry) {
    if (row.kind === "artifact") return shareArtifact(row.artifact);
    if (row.kind !== "note") return;
    const key = queryKeys.note(row.id);
    const note = client.getQueryData<NoteDto>(key) ?? (!offline && await client.fetchQuery({
      queryKey: key, queryFn: ({ signal }) => readNote(client, row.id, signal),
    }));
    if (!note) throw new Error("Reconnect to share this document.");
    const title = note.title || row.name;
    await Share.share({ title, message: [title, note.markdown].filter(Boolean).join("\n\n") });
  }

  function confirmDelete(row: BrowserEntry) {
    const type = row.kind === "folder" ? "folder" : row.kind === "note" ? "document" : "file";
    Alert.alert(`Delete ${type}?`, row.name, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => void run(row, `Could not delete ${type}`, async () => {
          if (row.kind === "folder") return model.remove(row.id);
          if (row.kind === "note") return deleteNote(client, enqueueMutation, row.id);
          await deleteArtifact(row.id);
          client.setQueryData<ArtifactsPayload>(queryKeys.library, (current) => current && ({
            artifacts: current.artifacts.filter((file) => file.pathname !== row.id),
            projectLinks: current.projectLinks.filter((link) => link.pathname !== row.id),
          }));
          void client.invalidateQueries({ queryKey: queryKeys.library });
        }),
      },
    ]);
  }

  function options(row: BrowserEntry) {
    Keyboard.dismiss();
    const canPin = row.kind === "artifact" && !isTextArtifact(row.name) && hasStore();
    const pinned = canPin && artifactOfflineState(row.id).pinned;
    const canDelete = row.kind !== "folder" || (row.count === 0 && !!notes.data && !!files.data && !model.isLoading);
    showMenu(row.name, [
      { label: "Open", icon: FolderOpenIcon, onPress: () => open(row, null) },
      ...(acrossFolders ? [{
        label: "Show in folder", icon: FolderIcon, onPress: () => openFolder(row.parentId),
      }] : []),
      { label: "Move", icon: FolderTreeIcon, onPress: () => setSheet({ type: "move", row }) },
      row.kind === "folder"
        ? { label: "Rename", icon: PencilIcon, onPress: () => setSheet({ type: "name", folder: row }) }
        : { label: "Share", icon: ShareIcon, onPress: () => void run(row, "Could not share", () => share(row)) },
      ...(canPin ? [{
        label: pinned ? "Stop keeping offline" : "Keep offline", icon: DownloadIcon,
        onPress: () => void run(row, "Could not update offline copy", () => keepArtifactOffline(row.id, !pinned)),
      }] : []),
      ...(canDelete ? [{
        label: "Delete", icon: TrashIcon, destructive: true, onPress: () => confirmDelete(row),
      }] : []),
    ]);
  }

  function chooseSort(next: FileSort) {
    setSort(next);
    resetScroll();
  }
  const closeSheet = () => setSheet(null);
  const emptyTitle = libraryEmptyCopy({ folderId, filtered: filtered || !!query, offline });
  const empty = pending ? <LoadingCenter /> : offlineEmpty ? <ErrorState variant="offline" compact />
    : showError ? undefined : query || filtered ? (
      <EmptyState
        icon={SearchXIcon}
        title={emptyTitle}
        action={{ label: "Clear search and filters", onPress: clearFilters }}
      />
    ) : (
      <EmptyState
        icon={FolderOpenIcon}
        title={emptyTitle}
        description={offline ? "Reconnect to see more files." : "Upload a file or create a document to get started."}
      />
    );

  return (
    <View className="flex-1">
      {!offlineEmpty ? <OfflineBanner compact /> : null}
      {showError ? (
        <RetryBanner className="mx-5 mb-3" message={queryErrorMessage(loadError, "Could not load files.")} onPress={retry} />
      ) : null}
      {model.isLoading ? <LoadingCenter /> : missingFolder ? (
        <EmptyState title="Folder unavailable" action={{ label: "Go back", onPress: () => router.back() }} />
      ) : (
        <>
          <View className="mx-5 flex-row items-center">
            <SearchField
              containerClassName="flex-1" accessibilityLabel="Search all files" placeholder="Search all files"
              value={search} returnKeyType="search" clearButtonMode="never"
              onChangeText={(text) => { setSearch(text); resetScroll(); }}
            />
            {search ? <IconButton icon={XIcon} label="Clear search" onPress={() => { setSearch(""); resetScroll(); }} /> : null}
          </View>
          <View className="mt-3">
            <ScrollView
              horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 4 }}
            >
              <LibraryUpload onUploaded={async (pathname: string) => {
                if (folderId) await model.move("artifact", pathname, folderId);
                clearFilters();
              }} />
              <Button label="New folder" size="sm" variant="secondary" icon={FolderIcon} onPress={() => setSheet({ type: "name" })} />
              <Button label="New document" size="sm" variant="secondary" icon={FilePlusIcon} loading={creating} onPress={newDocument} />
            </ScrollView>
          </View>
          <View className="mx-5 mt-1 flex-row items-center gap-3 border-b border-border/50">
            <Pressable
              accessibilityRole="button" accessibilityLabel={`Sort by ${sort}`}
              className="min-h-12 flex-row items-center gap-1 active:opacity-60"
              onPress={() => showMenu("Sort by", [
                { label: "Name (A–Z)", selected: sort === "name", onPress: () => chooseSort("name") },
                { label: "Date (newest first)", selected: sort === "date", onPress: () => chooseSort("date") },
              ])}
            >
              <Text variant="detail" weight="medium">{sort === "name" ? "Name" : "Date"}</Text>
              <Icon as={ChevronDownIcon} size={14} className="text-foreground" />
            </Pressable>
            <View className="min-w-0 flex-1 items-end">
              <Pressable
                accessibilityRole="button" accessibilityLabel={`Filter: ${filterLabel}`}
                accessibilityState={{ selected: filtered }}
                onPress={() => setSheet({ type: "filter" })}
                className="min-h-11 max-w-full flex-row items-center gap-1.5 active:opacity-60"
              >
                <Icon as={ListFilterIcon} size={18} className={filtered ? "text-foreground" : "text-muted-foreground"} />
                <Text variant="secondary" weight="medium" tone={filtered ? "default" : "muted"} numberOfLines={1} className="shrink">
                  {filterLabel}
                </Text>
              </Pressable>
            </View>
            <IconButton
              label={grid ? "List view" : "Grid view"} icon={grid ? ListIcon : LayoutGridIcon}
              className="-mr-2" iconSize={20} onPress={() => setGrid(!grid)}
            />
          </View>
          <LegendList
            ref={list}
            className="flex-1"
            data={rows}
            extraData={`${grid}:${busy}`}
            keyExtractor={keyFor}
            numColumns={grid ? Math.max(2, Math.floor(width / 180)) : 1}
            estimatedItemSize={grid ? 176 : 68}
            recycleItems
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentInsetAdjustmentBehavior="never"
            contentContainerStyle={{ paddingHorizontal: 14, paddingTop: grid ? 14 : 4, paddingBottom: hubListContentBottom() }}
            ListEmptyComponent={empty}
            renderItem={({ item }) => (
              <FileBrowserRow
                row={item} grid={grid} busy={busy === keyFor(item)}
                location={acrossFolders ? folderPath(byId, item.parentId) : undefined}
                onOpen={open} onMenu={options}
              />
            )}
          />
        </>
      )}
      {menuSheet}
      {sheet?.type === "filter" ? (
        <FilterSheet
          filter={filter} scope={scope} projects={projectOptions} goals={goalOptions}
          onClose={closeSheet}
          onApply={(kind, link) => { setFilter(kind); setScope(link); closeSheet(); resetScroll(); }}
        />
      ) : sheet?.type === "name" ? (
        <FolderNameSheet
          name={sheet.folder?.name} onClose={closeSheet}
          onSave={async (name) => {
            if (sheet.folder) return model.rename(sheet.folder.id, name);
            await model.create(name, folderId);
            clearFilters();
          }}
        />
      ) : sheet?.type === "move" ? (
        <MoveSheet
          row={sheet.row} folders={byId} onClose={closeSheet}
          onMove={(parentId) => model.move(sheet.row.kind, sheet.row.id, parentId)}
        />
      ) : null}
      {viewer ? (
        <LibraryImageViewer
          {...viewer} onClose={closeViewer}
          onIndexChange={(index) => setViewer((current) => current && ({ ...current, index }))}
        />
      ) : null}
    </View>
  );
}
