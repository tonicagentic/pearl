import { useCallback, useState } from "react";
import { Platform, Share } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import { deleteTempFileSafe } from "@/src/local-data-wipe";
import { sessionInvalid } from "@/src/session-store";
import { requireStepUpAuth } from "@/src/biometric-lock";

export function useAccountDataExport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportData = useCallback(() => {
    if (busy) return;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const auth = await requireStepUpAuth(
          "Confirm exporting your Pearl data",
        );
        if (!auth.ok) {
          if (auth.error) setError(auth.error);
          return;
        }
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/account/export`, {
          headers: credential
            ? { authorization: `Bearer ${credential}` }
            : undefined,
        });
        if (response.status === 401) {
          sessionInvalid();
          throw new Error("Signed out. Sign in again.");
        }
        if (!response.ok) {
          throw new Error(
            await exportErrorMessage(response, "Could not export data."),
          );
        }
        const stamp = new Date().toISOString().slice(0, 10);
        const filename = `pearl-export-${stamp}.zip`;
        const buffer = await response.arrayBuffer();
        const file = new File(Paths.cache, filename);
        file.create({ overwrite: true });
        file.write(new Uint8Array(buffer));
        try {
          if (Platform.OS === "ios") {
            await Share.share({ url: file.uri, title: filename });
          } else if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(file.uri, {
              dialogTitle: filename,
              mimeType: "application/zip",
              UTI: "public.zip-archive",
            });
          } else {
            await Share.share({ url: file.uri, title: filename });
          }
        } finally {
          deleteTempFileSafe(file);
        }
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not export data.",
        );
      } finally {
        setBusy(false);
      }
    })();
  }, [busy]);

  return { busy, error, exportData };
}

async function exportErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string;
      error?: { message?: string } | string;
    };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
    if (
      body.error &&
      typeof body.error === "object" &&
      typeof body.error.message === "string" &&
      body.error.message.trim()
    ) {
      return body.error.message;
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  } catch {
    // Use the stable fallback.
  }
  return fallback;
}
