const BASE = "https://api.typefully.com/v1";

export type TypefullyDraftSummary = {
  readonly id: number;
  readonly textFirstTweet: string;
  readonly numTweets: number;
  readonly scheduledDate?: string | null;
  readonly shareUrl?: string | null;
};

async function typefullyRequest<T>(
  apiKey: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "X-API-KEY": `Bearer ${apiKey}`,
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Typefully API error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export async function listTypefullyDrafts(
  apiKey: string,
  kind: "scheduled" | "published" = "scheduled",
): Promise<readonly TypefullyDraftSummary[]> {
  const path =
    kind === "published"
      ? "/drafts/recently-published/"
      : "/drafts/recently-scheduled/";
  const rows = await typefullyRequest<
    Array<{
      id: number;
      text_first_tweet?: string;
      num_tweets?: number;
      scheduled_date?: string | null;
      share_url?: string | null;
    }>
  >(apiKey, path);
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    textFirstTweet: row.text_first_tweet ?? "",
    numTweets: row.num_tweets ?? 1,
    scheduledDate: row.scheduled_date ?? null,
    shareUrl: row.share_url ?? null,
  }));
}

export async function createTypefullyDraft(
  apiKey: string,
  input: {
    readonly content: string;
    readonly scheduleDate?: string | null;
    readonly threadify?: boolean;
  },
): Promise<{
  readonly id: number;
  readonly shareUrl?: string | null;
  readonly scheduledDate?: string | null;
}> {
  const body: Record<string, unknown> = {
    content: input.content,
    threadify: input.threadify ?? false,
  };
  if (input.scheduleDate) {
    body["schedule-date"] = input.scheduleDate;
  }
  const data = await typefullyRequest<{
    id: number;
    share_url?: string | null;
    scheduled_date?: string | null;
  }>(apiKey, "/drafts/", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return {
    id: data.id,
    shareUrl: data.share_url ?? null,
    scheduledDate: data.scheduled_date ?? null,
  };
}
