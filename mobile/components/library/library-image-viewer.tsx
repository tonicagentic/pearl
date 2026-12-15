import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";

import {
  ImageViewer,
  measureViewerOrigin,
  type ImageViewerItem,
  type ViewerOrigin,
} from "@/components/image-viewer";
import {
  artifactBytes,
  shareArtifact,
  type ArtifactDto,
} from "@/src/artifacts-client";
import { imageDataUri } from "@/src/media-disk-cache";

export type { ViewerOrigin };
export { measureViewerOrigin };

type LibraryImageViewerProps = {
  readonly images: readonly ArtifactDto[];
  readonly index: number;
  readonly origin: ViewerOrigin | null;
  readonly onClose: () => void;
  readonly onIndexChange?: (index: number) => void;
};

/**
 * Full-screen library gallery: springs open from a thumbnail rect, pages
 * horizontally, and supports pinch / double-tap zoom per image.
 */
export function LibraryImageViewer({
  images,
  index,
  origin,
  onClose,
  onIndexChange,
}: LibraryImageViewerProps) {
  const [loaded, setLoaded] = useState<{ path: string; uri: string }>();
  const path = images[index]?.pathname;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void artifactBytes(path, controller.signal).then((bytes) => {
      if (!controller.signal.aborted) setLoaded({ path, uri: imageDataUri(path, bytes) });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      onClose();
      Alert.alert("File unavailable", error instanceof Error ? error.message : "Try again.");
    });
    return () => controller.abort();
  }, [path, onClose]);
  const viewerImages = useMemo(
    (): ImageViewerItem[] =>
      images.map((item) => ({
        id: item.pathname,
        uri: loaded?.path === item.pathname ? loaded.uri : "",
        title: item.basename,
      })),
    [images, loaded],
  );

  const onShare = useCallback(async (item: ImageViewerItem) => {
    const artifact = images.find((row) => row.pathname === item.id);
    if (!artifact) return;
    await shareArtifact(artifact);
  }, [images]);

  return (
    <ImageViewer
      images={viewerImages}
      index={index}
      origin={origin}
      onClose={onClose}
      onIndexChange={onIndexChange}
      onShare={onShare}
    />
  );
}
