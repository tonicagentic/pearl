import { File, Paths } from "expo-file-system";

import { authedFetch, authedJson, HttpError } from "./http";
import { hasPendingAction } from "./offline/actions";
import { cached, mergePending, type QuerySource } from "./offline/workspace-read";

export type WikiPageKind = "page" | "instruction";

export type WikiPageDto = {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortIndex: number;
  readonly version: number;
  readonly pageKind: WikiPageKind;
  readonly title: string;
  readonly markdown: string;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type WikiPageMetaDto = {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortIndex: number;
  readonly version: number;
  readonly pageKind: WikiPageKind;
  readonly title: string;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type WikiRevisionDto = {
  readonly id: string;
  readonly pageId: string;
  readonly version: number;
  readonly title: string;
  readonly markdown: string;
  readonly actor: "user" | "agent";
  readonly createdAt: string;
};

export type WikiBootstrap = {
  readonly pages: readonly WikiPageMetaDto[];
  readonly openPageId: string | null;
};

export type WikiSaveResult =
  | { readonly ok: true; readonly page: WikiPageDto; readonly coalesced?: boolean }
  | { readonly ok: false; readonly conflict: true; readonly page: WikiPageDto };

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  return body.error ?? `Request failed (${response.status}).`;
}

/** Bootstrap the wiki tree and preferred open page. */
export async function fetchWikiBootstrap(source?: QuerySource): Promise<WikiBootstrap> {
  const local = () => cached<WikiPageMetaDto[]>(source, ["wiki"]);
  if (hasPendingAction("wiki-tree") && local()) return { pages: local()!, openPageId: null };
  const data = await authedJson<{
    pages?: WikiPageMetaDto[];
    openPageId?: string | null;
  }>("/api/wiki?bootstrap=1", { signal: source?.signal });
  const current = local();
  return {
    pages: hasPendingAction("wiki-tree") && current ? current : mergePending("wiki", data.pages ?? [], current),
    openPageId: data.openPageId ?? null,
  };
}

/** List live pages or trash. */
export async function listWikiPages(options?: QuerySource & {
  readonly trash?: boolean;
}): Promise<readonly WikiPageMetaDto[]> {
  const path = options?.trash ? "/api/wiki?trash=1" : "/api/wiki";
  const data = await authedJson<{ pages?: WikiPageMetaDto[] }>(path, { signal: options?.signal });
  const current = cached<WikiPageMetaDto[]>(options, options?.trash ? ["wiki", "trash"] : ["wiki"]);
  return hasPendingAction("wiki-tree") && current ? current : mergePending("wiki", data.pages ?? [], current);
}

export async function fetchWikiPage(pageId: string, signal?: AbortSignal, trash = false): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>(
    `/api/wiki/${encodeURIComponent(pageId)}${trash ? "?trash=1" : ""}`,
    { signal },
  );
  if (typeof data.page?.markdown !== "string") throw new Error("Page content unavailable.");
  return data.page;
}

export async function createWikiPage(input: {
  readonly mutationId?: string;
  readonly title?: string;
  readonly markdown?: string;
  readonly parentId?: string | null;
  readonly pageKind?: WikiPageKind;
} = {}): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>("/api/wiki", {
    method: "POST",
    json: input,
  });
  return data.page;
}

/** Save title/body. Returns conflict payload when expectedVersion is stale. */
export async function saveWikiPage(
  pageId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
    readonly expectedVersion: number;
  },
): Promise<WikiSaveResult> {
  const response = await authedFetch(
    `/api/wiki/${encodeURIComponent(pageId)}`,
    {
      method: "PATCH",
      json: input,
    },
  );
  const data = (await response.json().catch(() => null)) as {
    page?: WikiPageDto;
    coalesced?: boolean;
    conflict?: boolean;
    error?: string;
  } | null;

  if (response.status === 409 && data?.page) {
    return { ok: false, conflict: true, page: data.page };
  }
  if (!response.ok || !data?.page) {
    throw new HttpError(
      data?.error ?? `Request failed (${response.status}).`,
      response.status,
      data,
    );
  }
  // A move or trash operation can be queued while the text save is in flight.
  // Its tree metadata must survive the earlier save's acknowledgement.
  const local = hasPendingAction("wiki-tree")
    ? cached<WikiPageDto>(undefined, ["wiki", "page", pageId])
    : undefined;
  const page = local ? {
    ...data.page, parentId: local.parentId, sortIndex: local.sortIndex, deletedAt: local.deletedAt,
  } : data.page;
  return { ok: true, page, coalesced: data.coalesced };
}

export async function deleteWikiPage(pageId: string): Promise<void> {
  const response = await authedFetch(
    `/api/wiki/${encodeURIComponent(pageId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    throw new HttpError(await readError(response), response.status, null);
  }
}

export async function restoreWikiPageFromTrash(
  pageId: string,
): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>(
    `/api/wiki/${encodeURIComponent(pageId)}/trash/restore`,
    { method: "POST" },
  );
  return data.page;
}

export async function listWikiRevisions(
  pageId: string,
  signal?: AbortSignal,
): Promise<readonly WikiRevisionDto[]> {
  const data = await authedJson<{ revisions?: WikiRevisionDto[] }>(
    `/api/wiki/${encodeURIComponent(pageId)}/revisions`,
    { signal },
  );
  return data.revisions ?? [];
}

export async function restoreWikiRevision(
  pageId: string,
  revisionId: string,
  expectedVersion?: number,
): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>(
    `/api/wiki/${encodeURIComponent(pageId)}/restore`,
    {
      method: "POST",
      json: { revisionId, expectedVersion },
    },
  );
  return data.page;
}

/**
 * Download the markdown zip export into cache and return the local file URI.
 */
export async function downloadWikiExportZip(): Promise<{
  readonly uri: string;
  readonly name: string;
}> {
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `pearl-wiki-${stamp}.zip`;
  const response = await authedFetch("/api/wiki/export");
  if (!response.ok) {
    throw new HttpError(await readError(response), response.status, null);
  }
  const buffer = await response.arrayBuffer();
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(new Uint8Array(buffer));
  return { uri: file.uri, name };
}
