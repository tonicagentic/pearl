import { useState } from "react";
import { Alert, Platform } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { PillChip } from "@/components/ui/pill-chip";
import { MAX_ARTIFACT_BYTES } from "../../../lib/library/artifact-upload";
import { uploadArtifact } from "@/src/artifacts-client";
import { deleteTempFileSafe } from "@/src/local-data-wipe";
import { currentStore } from "@/src/offline/store";

export function LibraryUpload() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    if (busy) return;
    setBusy(true);
    const store = currentStore();
    let copy: File | undefined;
    try {
      const result = await getDocumentAsync({ copyToCacheDirectory: true });
      const asset = result.assets?.[0];
      if (!asset) return;
      const file = new File(asset.uri);
      // Only remove a picker-created copy, never the user's source document.
      if (Platform.OS !== "web" && asset.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, "")}/DocumentPicker/`)) {
        copy = file;
      }
      if ((asset.size ?? file.size) > MAX_ARTIFACT_BYTES) throw new Error("Choose a file up to 3 MB.");
      const bytes = asset.file ? new Uint8Array(await asset.file.arrayBuffer()) : await file.bytes();
      if (store === currentStore()) await uploadArtifact(asset.name, bytes, client);
    } catch (cause) {
      Alert.alert("Could not add file", cause instanceof Error ? cause.message : "Try again.");
    } finally {
      deleteTempFileSafe(copy);
      setBusy(false);
    }
  };
  return <PillChip label={busy ? "Adding…" : "Add file"} selected={false} onPress={pick} />;
}
