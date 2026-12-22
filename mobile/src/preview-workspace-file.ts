import { File, Paths } from "expo-file-system";
import { Alert } from "react-native";
import { mediaBytes } from "./media-disk-cache";
import { FILE_UNAVAILABLE } from "./offline/file-cache";
import { deleteTempFileSafe } from "./local-data-wipe";

import {
  fileBasename,
  isContentUrl,
  mimeTypeForPath,
  prefersInAppPreview,
} from "../../lib/design/file-preview";
import { previewKindForPath } from "../../lib/design/preview-kind";
import { isNativeDocument, isTextArtifactName } from "../../lib/library/artifact-types";

function sanitizeName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, "_").trim();
  return cleaned || "file.txt";
}

async function writePreviewFile(args: {
  readonly path: string;
  readonly content: string;
}): Promise<File | null> {
  const name = sanitizeName(fileBasename(args.path));
  const kind = previewKindForPath(args.path);
  const binary = kind === "image" || isNativeDocument(args.path);
  const trimmed = args.content.trim();

  // Borrowed files must never be deleted, even when the viewer throws.
  if (binary && /^file:/i.test(trimmed)) {
    const borrowed = new File(trimmed);
    return borrowed.exists ? borrowed : null;
  }
  let file: File | undefined;
  try {
    if (
      binary &&
      isContentUrl(trimmed) &&
      /^https?:\/\//i.test(trimmed)
    ) {
      const bytes = await mediaBytes(trimmed);
      file = new File(
        Paths.cache,
        `pearl-preview-${Date.now()}-${name}`,
      );
      file.create();
      file.writeSync(bytes);
      return file;
    }

    if (
      binary &&
      /^data:/i.test(trimmed)
    ) {
      const comma = trimmed.indexOf(",");
      if (comma < 0) return null;
      const meta = trimmed.slice(0, comma);
      const payload = trimmed.slice(comma + 1);
      file = new File(
        Paths.cache,
        `pearl-preview-${Date.now()}-${name}`,
      );
      file.create({ overwrite: true });
      if (/;base64$/i.test(meta)) {
        const binary = atob(payload);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        file.writeSync(bytes);
      } else {
        file.writeSync(decodeURIComponent(payload));
      }
      return file;
    }

    if (binary) return null;
    file = new File(
      Paths.cache,
      `pearl-preview-${Date.now()}-${name}`,
    );
    file.create({ overwrite: true });
    file.writeSync(args.content);
    return file;
  } catch (cause) {
    deleteTempFileSafe(file);
    if (cause instanceof Error && cause.message === FILE_UNAVAILABLE) {
      Alert.alert("File unavailable", FILE_UNAVAILABLE);
    }
    return null;
  }
}

/**
 * Present the platform file viewer (Quick Look / Android ACTION_VIEW).
 * Returns true when the system preview was presented.
 */
export async function previewWorkspaceFile(args: {
  readonly path: string;
  readonly content: string;
}): Promise<boolean> {
  const kind = previewKindForPath(args.path);
  if (prefersInAppPreview(args.path) || kind === "svg" || kind === "text" &&
    !isNativeDocument(args.path) && !isTextArtifactName(args.path)) return false;

  const file = await writePreviewFile(args);
  if (!file) return false;
  const opened = await presentNativeFile(file, args.path);
  if (!opened && !/^file:/i.test(args.content.trim())) deleteTempFileSafe(file);
  return opened;
}

/** Expo resolves at presentation, not dismissal. Leave successful handoffs
 * for Pearl's next startup/sign-out temp-file sweep. */
export async function presentNativeFile(file: File, path: string): Promise<boolean> {
  try {
    const mimeType = mimeTypeForPath(path);
    const can = await file.canPreview({ mimeType });
    if (!can) return false;
    await file.preview({ title: fileBasename(path), mimeType });
    return true;
  } catch {
    return false;
  }
}
