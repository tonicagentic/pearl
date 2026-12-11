import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

export type GlobalSearchKind =
  | "chat"
  | "project"
  | "goal"
  | "task"
  | "note"
  | "wiki"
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
};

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
  return payload.results ?? [];
}
