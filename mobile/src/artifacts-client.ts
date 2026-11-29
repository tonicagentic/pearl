import { useEffect, useState } from "react";
import { File, Paths } from "expo-file-system";

import { artifactKindFromBasename, type ArtifactKind } from "../../lib/library/artifact-kind";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import {
  peekCachedMediaUri,
  seedMediaCache,
} from "./media-disk-cache";
import { sessionInvalid } from "./session-store";

export type ArtifactDto = {
  readonly pathname: string;
  readonly basename: string;
  readonly size: number;
  readonly uploadedAt: string;
  readonly kind: ArtifactKind;
};

export type ProjectArtifactLinkDto = {
  readonly pathname: string;
  readonly projectId: string;
  readonly projectName: string;
  readonly title: string;
};

export type ArtifactsPayload = {
  readonly artifacts: readonly ArtifactDto[];
  readonly projectLinks: readonly ProjectArtifactLinkDto[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

/** Auth headers for Image / download requests (no content-type). */
export function artifactAuthHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return credential ? { authorization: `Bearer ${credential}` } : {};
}

/** Absolute content URL for an artifact pathname. */
export function artifactContentUrl(
  pathname: string,
  options?: { readonly download?: boolean },
): string {
  const params = new URLSearchParams({ pathname });
  if (options?.download) params.set("download", "1");
  return `${AGENT_URL}/api/artifacts/content?${params.toString()}`;
}

export async function listArtifacts(): Promise<ArtifactsPayload> {
  const response = await fetch(`${AGENT_URL}/api/artifacts`, {
    headers: authHeaders(),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to view your library.");
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(data?.error ?? "Failed to load library.");
  }
  const data = (await response.json()) as {
    artifacts?: readonly {
      pathname: string;
      basename: string;
      size: number;
      uploadedAt: string;
      kind?: ArtifactKind;
    }[];
    projectLinks?: readonly ProjectArtifactLinkDto[];
  };
  return {
    artifacts: (data.artifacts ?? []).map((row) => ({
      pathname: row.pathname,
      basename: row.basename,
      size: row.size,
      uploadedAt: row.uploadedAt,
      kind: row.kind ?? artifactKindFromBasename(row.basename),
    })),
    projectLinks: data.projectLinks ?? [],
  };
}

export async function deleteArtifact(pathname: string): Promise<void> {
  const response = await fetch(`${AGENT_URL}/api/artifacts`, {
    method: "DELETE",
    headers: authHeaders(),
    body: JSON.stringify({ pathname }),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to delete library items.");
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(data?.error ?? "Failed to delete.");
  }
}

/** Load text body for an editable Library artifact. */
export async function fetchArtifactText(pathname: string): Promise<string> {
  const response = await fetch(artifactContentUrl(pathname), {
    headers: artifactAuthHeaders(),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to open library items.");
  }
  if (!response.ok) {
    throw new Error("Could not load that file.");
  }
  return response.text();
}

/** Overwrite text/markdown body for a Library artifact pathname. */
export async function saveArtifactText(
  pathname: string,
  content: string,
): Promise<void> {
  const response = await fetch(`${AGENT_URL}/api/artifacts/content`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify({ pathname, content }),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to save library items.");
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(data?.error ?? "Failed to save.");
  }
}

function sanitizeName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, "_").trim();
  return cleaned || "file";
}

/** Download artifact bytes with auth into a cache file for preview/share. */
export async function downloadArtifactToCache(
  item: Pick<ArtifactDto, "pathname" | "basename">,
): Promise<File> {
  const response = await fetch(artifactContentUrl(item.pathname), {
    headers: artifactAuthHeaders(),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to open library items.");
  }
  if (!response.ok) {
    throw new Error("Could not download that file.");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const file = new File(
    Paths.cache,
    `pearl-library-${Date.now()}-${sanitizeName(item.basename)}`,
  );
  file.create({ overwrite: true });
  file.writeSync(bytes);
  return file;
}

/**
 * Auth-aware disk cache for Library image thumbnails, keyed by artifact
 * pathname (not the rotating content URL).
 */
export async function ensureArtifactImageCached(
  pathname: string,
): Promise<string> {
  const key = pathname.trim();
  if (!key) return artifactContentUrl(pathname);
  const hit = peekCachedMediaUri(key);
  if (hit) return hit;

  try {
    const response = await fetch(artifactContentUrl(pathname), {
      headers: artifactAuthHeaders(),
    });
    if (response.status === 401) {
      sessionInvalid();
      return artifactContentUrl(pathname);
    }
    if (!response.ok) return artifactContentUrl(pathname);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const cached = await seedMediaCache({
      url: artifactContentUrl(pathname),
      bytes,
      key,
    });
    return cached ?? artifactContentUrl(pathname);
  } catch {
    return artifactContentUrl(pathname);
  }
}

/** Prefer cached file:// for Library grid tiles; fall back to authenticated URL. */
export function useArtifactImageUri(pathname: string): string {
  const remote = artifactContentUrl(pathname);
  const [uri, setUri] = useState(
    () => peekCachedMediaUri(pathname) || remote,
  );

  useEffect(() => {
    const hit = peekCachedMediaUri(pathname);
    if (hit) {
      setUri(hit);
      return;
    }
    setUri(remote);
    void ensureArtifactImageCached(pathname).then(setUri);
  }, [pathname, remote]);

  return uri;
}
