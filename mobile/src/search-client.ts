import { mobileQuoteHref } from "../../lib/search/quote-href";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";
import { reconcileHistory, searchHistory } from "./offline/history";
import { getLocal, searchLocal } from "./offline/store";
import type { QuoteDto } from "./quotes-client";
import type { ArtifactDto } from "./artifacts-client";

export type GlobalSearchKind =
  | "chat"
  | "project"
  | "goal"
  | "task"
  | "note"
  | "wiki"
  | "file"
  | "quote";

export type GlobalSearchHit = {
  readonly kind: GlobalSearchKind;
  readonly id: string;
  readonly title: string;
  readonly snippet: string | null;
  readonly href: string;
  readonly mobileHref: string;
  readonly updatedAt: string;
  readonly status?: string | null;
  readonly mode?: "durable" | "quick";
};

const paths = {
  project: "/projects", goal: "/goals", task: "/tasks", note: "/notes", wiki: "/wiki",
};

export function searchSavedWorkspace(query: string, limit = 30): GlobalSearchHit[] {
  const workspace = searchLocal("search:", query, limit).flatMap((key) => {
    const row = getLocal<{ id: string; title: string; kind: keyof typeof paths }>(key);
    if (!row || !paths[row.kind]) return [];
    const mobileHref = `${paths[row.kind]}/${encodeURIComponent(row.id)}`;
    return [{ kind: row.kind, id: row.id, title: row.title, href: mobileHref,
      mobileHref, updatedAt: "", snippet: null }];
  });
  const chats = searchHistory(query, limit).map((hit) => ({
    ...hit, kind: "chat" as const, href: "/chat", mobileHref: "/",
  }));
  const saved: GlobalSearchHit[] = [];
  for (const key of searchLocal("quote:", query, limit)) {
    const row = getLocal<QuoteDto>(key);
    if (!row) continue;
    saved.push({
      kind: "quote", id: row.id, title: row.text.slice(0, 90), snippet: row.chatTitle,
      href: "/library", mobileHref: mobileQuoteHref(row.id),
      updatedAt: row.createdAt,
    });
  }
  // Text bodies and metadata have separate indexes. A filename can hit both.
  const filePaths = new Set(["artifact-row:", "artifact-text:"].flatMap(prefix =>
    searchLocal(prefix, query, limit).map(key => key.slice(prefix.length))));
  for (const path of filePaths) {
    const row = getLocal<ArtifactDto>(`artifact-row:${path}`);
    if (!row) continue;
    const kind = row.kind === "image" ? "images" : "files";
    saved.push({
      kind: "file", id: path, title: row.basename, snippet: null, href: "/library",
      mobileHref: `/library?kind=${kind}&item=${encodeURIComponent(path)}`, updatedAt: row.uploadedAt,
    });
  }
  return [...chats, ...workspace, ...saved];
}

export async function searchWorkspace(
  query: string,
  limit = 30,
): Promise<readonly GlobalSearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const credential = getAuthCookie();
  const url = `${AGENT_URL}/api/search?q=${encodeURIComponent(trimmed)}&limit=${encodeURIComponent(String(limit))}`;
  const response = await fetch(url, {
    headers: credential ? { authorization: `Bearer ${credential}` } : undefined,
  });

  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to search your workspace.");
  }
  if (!response.ok) {
    throw new Error(`Could not search (${response.status}).`);
  }

  const payload = (await response.json()) as {
    results?: readonly GlobalSearchHit[];
  };
  return (payload.results ?? []).flatMap((hit) => {
    if (hit.kind === "chat") return reconcileHistory([hit]);
    // Older servers return "/library" without a quote id in the URL.
    if (hit.kind === "quote") return [{ ...hit, mobileHref: mobileQuoteHref(hit.id) }];
    return [hit];
  });
}
