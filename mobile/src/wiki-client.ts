import { File, Paths } from "expo-file-system";

import { authedFetch, authedJson, HttpError } from "./http";

export type WikiPageDto = {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortIndex: number;
  readonly version: number;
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
export async function fetchWikiBootstrap(): Promise<WikiBootstrap> {
  const data = await authedJson<{
    pages?: WikiPageMetaDto[];
    openPageId?: string | null;
  }>("/api/wiki?bootstrap=1");
  return {
    pages: data.pages ?? [],
    openPageId: data.openPageId ?? null,
  };
}

/** List live pages or trash. */
export async function listWikiPages(options?: {
  readonly trash?: boolean;
}): Promise<readonly WikiPageMetaDto[]> {
  const path = options?.trash ? "/api/wiki?trash=1" : "/api/wiki";
  const data = await authedJson<{ pages?: WikiPageMetaDto[] }>(path);
  return data.pages ?? [];
}

export async function fetchWikiPage(pageId: string): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>(
    `/api/wiki/${encodeURIComponent(pageId)}`,
  );
  return data.page;
}

export async function createWikiPage(input: {
  readonly title?: string;
  readonly markdown?: string;
  readonly parentId?: string | null;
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
  return { ok: true, page: data.page, coalesced: data.coalesced };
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
): Promise<readonly WikiRevisionDto[]> {
  const data = await authedJson<{ revisions?: WikiRevisionDto[] }>(
    `/api/wiki/${encodeURIComponent(pageId)}/revisions`,
  );
  return data.revisions ?? [];
}

export async function restoreWikiRevision(
  pageId: string,
  revisionId: string,
): Promise<WikiPageDto> {
  const data = await authedJson<{ page: WikiPageDto }>(
    `/api/wiki/${encodeURIComponent(pageId)}/restore`,
    {
      method: "POST",
      json: { revisionId },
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
