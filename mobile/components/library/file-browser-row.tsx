import { useRef, type ElementRef } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import {
  EllipsisIcon, FileIcon, FileSpreadsheetIcon, FileTextIcon, FolderIcon, ImageIcon,
} from "@/components/ui/icons";
import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { artifactAuthHeaders, useArtifactImageUri, type ArtifactDto } from "@/src/artifacts-client";
import type { BrowserEntry } from "./file-browser";
import { formatLibraryListDate, formatSize } from "./library-format";

function Photo({ item }: { item: ArtifactDto }) {
  const uri = useArtifactImageUri(item.pathname, item.uploadedAt);
  if (!uri) return <Icon as={ImageIcon} size={22} className="text-muted-foreground" />;
  return (
    <Image
      source={uri.startsWith("data:") ? { uri } : { uri, headers: artifactAuthHeaders() }}
      recyclingKey={item.pathname}
      cachePolicy="memory"
      contentFit="cover"
      style={{ width: "100%", height: "100%" }}
    />
  );
}

function Preview({ row, grid }: { row: BrowserEntry; grid: boolean }) {
  if (row.kind === "folder") {
    return <Icon as={FolderIcon} size={grid ? 48 : 32} className="text-sky-500 dark:text-sky-400" />;
  }
  if (row.kind === "note") {
    if (grid && row.note.preview?.trim()) {
      return (
        <View className="w-full px-4">
          <Text variant="secondary" tone="default" numberOfLines={4}>
            {row.note.preview.trim()}
          </Text>
        </View>
      );
    }
    return <Icon as={FileTextIcon} size={grid ? 38 : 24} className="text-foreground" />;
  }
  if (row.artifact.kind === "image") return <Photo item={row.artifact} />;
  const extension = row.name.match(/\.([a-z0-9]{1,6})$/i)?.[1]?.toUpperCase();
  const sheet = extension && ["XLS", "XLSX", "CSV", "TSV"].includes(extension);
  return (
    <>
      <Icon
        as={sheet ? FileSpreadsheetIcon : FileIcon}
        className={sheet ? "text-emerald-500" : extension === "PDF" ? "text-rose-500" : "text-muted-foreground"}
        size={grid ? 34 : 24}
      />
      {grid && extension ? <Text variant="caption" weight="medium" className="mt-1">{extension}</Text> : null}
    </>
  );
}

function metadata(row: BrowserEntry) {
  if (row.kind === "folder") return `${row.count} ${row.count === 1 ? "item" : "items"}`;
  if (row.kind === "note") {
    return [formatLibraryListDate(row.note.updatedAt), row.note.projectName].filter(Boolean).join(" · ");
  }
  return [
    formatLibraryListDate(row.artifact.uploadedAt),
    formatSize(row.artifact.size),
    ...row.projects.values(),
  ].filter(Boolean).join(" · ");
}

export type ThumbnailView = ElementRef<typeof View>;

export function FileBrowserRow({ row, grid, location, busy, onOpen, onMenu }: {
  row: BrowserEntry;
  grid: boolean;
  location?: string;
  busy: boolean;
  onOpen: (row: BrowserEntry, thumbnail: ThumbnailView | null) => void;
  onMenu: (row: BrowserEntry) => void;
}) {
  const thumbnail = useRef<ThumbnailView>(null);
  const details = metadata(row);
  const showMenu = () => onMenu(row);
  return (
    <View className={grid ? "mx-1.5 mb-4" : "mx-1.5 flex-row items-center"}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[row.name, details, location].filter(Boolean).join(", ")}
        disabled={busy}
        className={grid ? "active:opacity-60" : "min-h-[68px] flex-1 flex-row items-center gap-3 py-2 active:opacity-60"}
        onPress={() => onOpen(row, thumbnail.current)}
        onLongPress={showMenu}
      >
        <View
          ref={thumbnail}
          collapsable={false}
          className={grid
            ? "h-28 w-full items-center justify-center overflow-hidden rounded-2xl bg-muted"
            : row.kind === "folder"
              ? "size-11 items-center justify-center"
              : "size-11 items-center justify-center overflow-hidden rounded-xl bg-muted"}
        >
          <Preview row={row} grid={grid} />
        </View>
        <View className={grid ? "mt-2 gap-0.5 pl-1" : "min-w-0 flex-1 gap-0.5"}>
          <Text
            variant="detail"
            weight="medium"
            numberOfLines={1}
            ellipsizeMode="middle"
            className={grid ? "pr-9" : undefined}
          >
            {row.name}
          </Text>
          <Text variant="secondary" numberOfLines={1}>{details}</Text>
          {location ? <Text variant="caption" numberOfLines={1} ellipsizeMode="head">{location}</Text> : null}
        </View>
      </Pressable>
      <View className={grid ? "absolute -right-2 top-[108px]" : "-mr-2"}>
        {busy ? (
          <View className="size-11 justify-center"><ActivityIndicator /></View>
        ) : (
          <IconButton
            label={`Options for ${row.name}`}
            icon={EllipsisIcon}
            iconSize={20}
            shape="circle"
            onPress={showMenu}
          />
        )}
      </View>
    </View>
  );
}
