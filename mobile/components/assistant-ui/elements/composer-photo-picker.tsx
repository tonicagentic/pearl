import { Icon } from "@/components/ui/icon";
import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { ChevronLeftIcon, ImageIcon } from "@/components/ui/icons";
import type * as MediaLibrary from "expo-media-library/legacy";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FC,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type MediaLibraryModule = typeof import("expo-media-library/legacy");

let cachedMediaLibrary: MediaLibraryModule | null | undefined;

/**
 * Lazy native load: OTA bundles can land on binaries built before
 * expo-media-library shipped. A missing native module must degrade to the
 * system picker, never crash the bundle at import time.
 */
function loadMediaLibrary(): MediaLibraryModule | null {
  if (cachedMediaLibrary !== undefined) return cachedMediaLibrary;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedMediaLibrary = require("expo-media-library/legacy") as MediaLibraryModule;
  } catch {
    cachedMediaLibrary = null;
  }
  return cachedMediaLibrary;
}

export type ComposerPickedPhoto = {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly fileName: string;
};

type AccessState = "loading" | "all" | "limited" | "denied";
type Asset = MediaLibrary.Asset;

const PAGE_SIZE = 60;
const GRID_GAP = 2;

/**
 * ChatGPT-style photo sheet: a rounded sheet over the chat with a small
 * "Photos" header, edge-to-edge grid, numbered selection badges, and a
 * floating bottom bar (back circle + "All Photos" / "Add N photos" pill).
 * iOS limited access shows only allowed assets plus a Manage access row;
 * denied access falls back to an explanatory state with a system-picker exit.
 */
export const ComposerPhotoPicker: FC<{
  readonly visible: boolean;
  /** How many more images the composer can accept right now. */
  readonly maxSelect: number;
  readonly onClose: () => void;
  readonly onAdd: (photos: readonly ComposerPickedPhoto[]) => void;
  /** Escape hatch to the system photo picker when access is denied. */
  readonly onUseSystemPicker?: () => void;
}> = ({ visible, maxSelect, onClose, onAdd, onUseSystemPicker }) => {
  const insets = useSafeAreaInsets();
  const [access, setAccess] = useState<AccessState>("loading");
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [assets, setAssets] = useState<readonly Asset[]>([]);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [adding, setAdding] = useState(false);
  const cursorRef = useRef<string | undefined>(undefined);
  const hasNextRef = useRef(true);
  const loadingRef = useRef(false);

  const loadPage = useCallback(async (reset: boolean) => {
    const mediaLibrary = loadMediaLibrary();
    if (!mediaLibrary) return;
    if (loadingRef.current) return;
    if (!reset && !hasNextRef.current) return;
    loadingRef.current = true;
    try {
      const page = await mediaLibrary.getAssetsAsync({
        first: PAGE_SIZE,
        after: reset ? undefined : cursorRef.current,
        mediaType: mediaLibrary.MediaType.photo,
        sortBy: [[mediaLibrary.SortBy.creationTime, false]],
      });
      cursorRef.current = page.endCursor;
      hasNextRef.current = page.hasNextPage;
      setAssets((current) =>
        reset ? page.assets : [...current, ...page.assets],
      );
    } catch {
      // Leave whatever is on screen; the user can close and retry.
    } finally {
      loadingRef.current = false;
    }
  }, []);

  const refreshAccess = useCallback(async () => {
    const mediaLibrary = loadMediaLibrary();
    if (!mediaLibrary) {
      setCanAskAgain(false);
      setAccess("denied");
      return;
    }
    const permission = await mediaLibrary.getPermissionsAsync();
    if (!permission.granted) {
      setCanAskAgain(permission.canAskAgain);
      setAccess("denied");
      return;
    }
    setAccess(permission.accessPrivileges === "limited" ? "limited" : "all");
    cursorRef.current = undefined;
    hasNextRef.current = true;
    void loadPage(true);
  }, [loadPage]);

  // The parent mounts this component only while the sheet is open, so each
  // open starts from fresh selection state.
  useEffect(() => {
    if (!visible) return;
    void (async () => {
      const mediaLibrary = loadMediaLibrary();
      if (!mediaLibrary) {
        setCanAskAgain(false);
        setAccess("denied");
        return;
      }
      const current = await mediaLibrary.getPermissionsAsync();
      if (current.granted) {
        void refreshAccess();
        return;
      }
      const requested = await mediaLibrary.requestPermissionsAsync();
      if (requested.granted) {
        void refreshAccess();
        return;
      }
      setCanAskAgain(requested.canAskAgain);
      setAccess("denied");
    })();
  }, [refreshAccess, visible]);

  const toggle = useCallback(
    (asset: Asset) => {
      setSelectedIds((current) => {
        if (current.includes(asset.id)) {
          return current.filter((id) => id !== asset.id);
        }
        if (current.length >= maxSelect) return current;
        return [...current, asset.id];
      });
    },
    [maxSelect],
  );

  const manageAccess = useCallback(async () => {
    const mediaLibrary = loadMediaLibrary();
    if (!mediaLibrary) return;
    await mediaLibrary.presentPermissionsPickerAsync([
      mediaLibrary.MediaType.photo,
    ]);
    void refreshAccess();
  }, [refreshAccess]);

  const confirm = useCallback(async () => {
    const mediaLibrary = loadMediaLibrary();
    if (!mediaLibrary) return;
    if (selectedIds.length === 0 || adding) return;
    setAdding(true);
    try {
      const byId = new Map(assets.map((asset) => [asset.id, asset]));
      const photos: ComposerPickedPhoto[] = [];
      for (const id of selectedIds) {
        const asset = byId.get(id);
        if (!asset) continue;
        let uri = asset.uri;
        try {
          const info = await mediaLibrary.getAssetInfoAsync(asset);
          uri = info.localUri ?? info.uri ?? asset.uri;
        } catch {
          // Fall back to the library URI.
        }
        photos.push({
          uri,
          width: asset.width,
          height: asset.height,
          fileName: asset.filename,
        });
      }
      if (photos.length > 0) onAdd(photos);
    } finally {
      setAdding(false);
    }
  }, [adding, assets, onAdd, selectedIds]);

  const renderAsset = useCallback(
    ({ item }: { item: Asset }) => {
      const order = selectedIds.indexOf(item.id);
      const selected = order >= 0;
      const capped = !selected && selectedIds.length >= maxSelect;
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={selected ? `Deselect ${item.filename}` : `Select ${item.filename}`}
          accessibilityState={{ selected, disabled: capped }}
          disabled={capped}
          onPress={() => toggle(item)}
          style={{
            flex: 1,
            aspectRatio: 1,
            marginRight: GRID_GAP,
            marginBottom: GRID_GAP,
            opacity: capped ? 0.45 : 1,
          }}
        >
          <Image
            source={{ uri: item.uri }}
            style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
            contentFit="cover"
            accessibilityLabel={item.filename}
          />
          {selected ? (
            <View className="bg-primary absolute right-1.5 bottom-1.5 size-6 items-center justify-center rounded-full">
              <Text
                weight="semibold"
                className="text-primary-foreground text-[12px]"
              >
                {order + 1}
              </Text>
            </View>
          ) : null}
        </Pressable>
      );
    },
    [maxSelect, selectedIds, toggle],
  );

  const hasSelection = selectedIds.length > 0;
  const showBar = access === "all" || access === "limited";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close photos"
          className="absolute inset-0 bg-black/25"
          onPress={onClose}
        />
        <View className="bg-background h-[62%] overflow-hidden rounded-t-[28px]">
          <View className="flex-row items-center gap-1.5 px-4 pt-4 pb-2.5">
            <Icon as={ImageIcon} className="text-primary size-[18px]" />
            <Text weight="semibold" className="text-[15px]">
              Photos
            </Text>
          </View>

          {access === "limited" ? (
            <View className="flex-row items-center gap-3 px-4 pb-2.5">
              <Text variant="secondary" tone="muted" className="flex-1">
                Pearl can only see the photos you&apos;ve allowed.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Manage photo access"
                className="bg-muted rounded-full px-3.5 py-1.5 active:opacity-70"
                onPress={() => void manageAccess()}
              >
                <Text variant="secondary" weight="semibold">
                  Manage access
                </Text>
              </Pressable>
            </View>
          ) : null}

          {access === "loading" ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator />
            </View>
          ) : access === "denied" ? (
            <View className="flex-1 items-center justify-center gap-4 px-8">
              <Text
                variant="body"
                className="text-center text-[16px] leading-[23px]"
              >
                Pearl needs photo access to show your library here. You can
                allow it in Settings, or use the system picker instead.
              </Text>
              {canAskAgain ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Allow photo access"
                  className="bg-foreground rounded-full px-6 py-3 active:opacity-80"
                  onPress={() =>
                    void loadMediaLibrary()
                      ?.requestPermissionsAsync()
                      .then(() => refreshAccess())
                  }
                >
                  <Text weight="semibold" className="text-background">
                    Allow photo access
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Settings"
                  className="bg-foreground rounded-full px-6 py-3 active:opacity-80"
                  onPress={() => void Linking.openSettings()}
                >
                  <Text weight="semibold" className="text-background">
                    Open Settings
                  </Text>
                </Pressable>
              )}
              {onUseSystemPicker ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Use system picker"
                  className="px-4 py-2 active:opacity-70"
                  onPress={onUseSystemPicker}
                >
                  <Text tone="muted">Use system picker</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <FlatList
              data={assets}
              keyExtractor={(item) => item.id}
              numColumns={3}
              renderItem={renderAsset}
              onEndReached={() => void loadPage(false)}
              onEndReachedThreshold={0.6}
              contentContainerStyle={{ paddingBottom: 84 }}
              ListEmptyComponent={
                <View className="items-center px-8 pt-16">
                  <Text tone="muted" className="text-center">
                    No photos to show.
                  </Text>
                </View>
              }
            />
          )}

          {showBar ? (
            <View
              className="absolute inset-x-0 bottom-0 flex-row items-center px-4 pt-2"
              style={{ paddingBottom: Math.max(insets.bottom, 12) }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                className="bg-foreground/85 size-11 items-center justify-center rounded-full active:opacity-75"
                onPress={onClose}
              >
                <Icon as={ChevronLeftIcon} className="text-background size-5" />
              </Pressable>
              <View className="flex-1 items-center">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasSelection
                      ? `Add ${selectedIds.length} ${selectedIds.length === 1 ? "photo" : "photos"}`
                      : "All Photos"
                  }
                  accessibilityState={{ disabled: !hasSelection || adding }}
                  disabled={!hasSelection || adding}
                  className={`h-11 flex-row items-center gap-2 rounded-full px-6 active:opacity-85 ${
                    hasSelection ? "bg-primary" : "bg-foreground"
                  }`}
                  onPress={() => void confirm()}
                >
                  {adding ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : null}
                  <Text
                    weight="semibold"
                    className={`text-[15px] ${hasSelection ? "text-primary-foreground" : "text-background"}`}
                  >
                    {hasSelection
                      ? `Add ${selectedIds.length} ${selectedIds.length === 1 ? "photo" : "photos"}`
                      : "All Photos"}
                  </Text>
                </Pressable>
              </View>
              <View className="size-11" />
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};
