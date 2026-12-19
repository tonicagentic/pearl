/**
 * Thin GitHub REST helpers for the session-free local chat path.
 * Mirrors the eve MCP readonly allowlist (repos / files / issues / PRs).
 * Tokens come from Vercel Connect via getGithubUserToken — never stored here.
 */

import { getGithubUserToken } from "@/lib/connections/tokens";

async function githubFetch<T>(
  token: string,
  pathOrUrl: string,
  init?: RequestInit,
): Promise<T> {
  const url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `https://api.github.com${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(
      `GitHub ${init?.method ?? "GET"} ${pathOrUrl} → ${res.status}` +
        (res.status === 403
          ? " (missing scope — reconnect GitHub in Settings)"
          : "") +
        `: ${detail}`,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Resolve a GitHub bearer for the signed-in user, or a clear error object. */
export async function resolveGithubToken(userId: string): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const token = await getGithubUserToken(userId);
    return { ok: true, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "GitHub token unavailable. Connect GitHub in Settings.",
    };
  }
}

export async function searchGithubRepositories(
  token: string,
  input: {
    readonly query: string;
    readonly perPage?: number | null;
  },
): Promise<{
  readonly totalCount: number;
  readonly incompleteResults: boolean;
  readonly repositories: readonly {
    readonly fullName: string;
    readonly description: string | null;
    readonly htmlUrl: string;
    readonly private: boolean;
    readonly stars: number;
    readonly language: string | null;
    readonly updatedAt: string | null;
  }[];
}> {
  const params = new URLSearchParams();
  params.set("q", input.query.trim());
  params.set("per_page", String(Math.min(Math.max(input.perPage ?? 10, 1), 20)));
  const data = await githubFetch<{
    total_count?: number;
    incomplete_results?: boolean;
    items?: Array<{
      full_name?: string;
      description?: string | null;
      html_url?: string;
      private?: boolean;
      stargazers_count?: number;
      language?: string | null;
      updated_at?: string | null;
    }>;
  }>(token, `/search/repositories?${params}`);

  return {
    totalCount: data.total_count ?? 0,
    incompleteResults: Boolean(data.incomplete_results),
    repositories: (data.items ?? []).map((item) => ({
      fullName: item.full_name ?? "",
      description: item.description ?? null,
      htmlUrl: item.html_url ?? "",
      private: Boolean(item.private),
      stars: item.stargazers_count ?? 0,
      language: item.language ?? null,
      updatedAt: item.updated_at ?? null,
    })),
  };
}

export async function getGithubFileContents(
  token: string,
  input: {
    readonly owner: string;
    readonly repo: string;
    readonly path: string;
    readonly ref?: string | null;
    readonly startLine?: number | null;
    readonly maxLines?: number | null;
    readonly maxChars?: number | null;
  },
): Promise<{
  readonly path: string;
  readonly type: string | null;
  readonly encoding: string | null;
  readonly size: number | null;
  readonly htmlUrl: string | null;
  readonly content: string | null;
  readonly truncated: boolean;
}> {
  const params = new URLSearchParams();
  if (input.ref?.trim()) params.set("ref", input.ref.trim());
  const qs = params.toString();
  const path = `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/contents/${input.path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/")}${qs ? `?${qs}` : ""}`;

  const data = await githubFetch<{
    path?: string;
    type?: string;
    encoding?: string;
    size?: number;
    html_url?: string;
    content?: string;
    download_url?: string | null;
  }>(token, path);

  const maxChars = Math.min(Math.max(input.maxChars ?? 12_000, 500), 40_000);
  const startLine = Math.max(input.startLine ?? 1, 1);
  const maxLines = Math.min(Math.max(input.maxLines ?? 300, 10), 2_000);

  let content: string | null = null;
  let truncated = false;
  if (data.encoding === "base64" && typeof data.content === "string") {
    const decoded = Buffer.from(data.content.replace(/\n/g, ""), "base64").toString(
      "utf8",
    );
    const lines = decoded.split("\n");
    const from = Math.min(startLine - 1, Math.max(lines.length - 1, 0));
    const through = Math.min(from + maxLines, lines.length);
    const sliced = lines.slice(from, through).join("\n");
    if (sliced.length > maxChars) {
      content = `${sliced.slice(0, maxChars)}\n…[truncated]`;
      truncated = true;
    } else {
      content = sliced;
      truncated = through < lines.length;
    }
  } else if (typeof data.content === "string") {
    const sliced = data.content.slice(0, maxChars);
    content = sliced;
    truncated = data.content.length > maxChars;
  }

  return {
    path: data.path ?? input.path,
    type: data.type ?? null,
    encoding: data.encoding ?? null,
    size: typeof data.size === "number" ? data.size : null,
    htmlUrl: data.html_url ?? null,
    content,
    truncated,
  };
}

export async function getGithubIssue(
  token: string,
  input: {
    readonly owner: string;
    readonly repo: string;
    readonly issueNumber: number;
  },
): Promise<{
  readonly number: number;
  readonly title: string;
  readonly state: string | null;
  readonly htmlUrl: string | null;
  readonly author: string | null;
  readonly labels: readonly string[];
  readonly body: string | null;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
}> {
  const data = await githubFetch<{
    number?: number;
    title?: string;
    state?: string;
    html_url?: string;
    user?: { login?: string };
    labels?: Array<{ name?: string } | string>;
    body?: string | null;
    created_at?: string;
    updated_at?: string;
  }>(
    token,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/issues/${input.issueNumber}`,
  );

  const labels = (data.labels ?? []).map((label) =>
    typeof label === "string" ? label : (label.name ?? ""),
  );

  return {
    number: data.number ?? input.issueNumber,
    title: data.title ?? "",
    state: data.state ?? null,
    htmlUrl: data.html_url ?? null,
    author: data.user?.login ?? null,
    labels: labels.filter(Boolean),
    body: data.body?.slice(0, 12_000) ?? null,
    createdAt: data.created_at ?? null,
    updatedAt: data.updated_at ?? null,
  };
}

export async function getGithubPullRequest(
  token: string,
  input: {
    readonly owner: string;
    readonly repo: string;
    readonly pullNumber: number;
  },
): Promise<{
  readonly number: number;
  readonly title: string;
  readonly state: string | null;
  readonly draft: boolean;
  readonly merged: boolean;
  readonly htmlUrl: string | null;
  readonly author: string | null;
  readonly base: string | null;
  readonly head: string | null;
  readonly body: string | null;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
}> {
  const data = await githubFetch<{
    number?: number;
    title?: string;
    state?: string;
    draft?: boolean;
    merged?: boolean;
    html_url?: string;
    user?: { login?: string };
    base?: { ref?: string };
    head?: { ref?: string };
    body?: string | null;
    created_at?: string;
    updated_at?: string;
  }>(
    token,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pullNumber}`,
  );

  return {
    number: data.number ?? input.pullNumber,
    title: data.title ?? "",
    state: data.state ?? null,
    draft: Boolean(data.draft),
    merged: Boolean(data.merged),
    htmlUrl: data.html_url ?? null,
    author: data.user?.login ?? null,
    base: data.base?.ref ?? null,
    head: data.head?.ref ?? null,
    body: data.body?.slice(0, 12_000) ?? null,
    createdAt: data.created_at ?? null,
    updatedAt: data.updated_at ?? null,
  };
}

export async function getGithubRepository(
  token: string,
  input: {
    readonly owner: string;
    readonly repo: string;
  },
): Promise<{
  readonly fullName: string;
  readonly private: boolean;
  readonly htmlUrl: string | null;
}> {
  const data = await githubFetch<{
    full_name?: string;
    private?: boolean;
    html_url?: string;
  }>(
    token,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`,
  );

  return {
    fullName: data.full_name ?? `${input.owner}/${input.repo}`,
    private: Boolean(data.private),
    htmlUrl: data.html_url ?? null,
  };
}

export async function createGithubIssue(
  token: string,
  input: {
    readonly owner: string;
    readonly repo: string;
    readonly title: string;
    readonly body?: string | null;
    readonly labels?: readonly string[] | null;
  },
): Promise<{
  readonly number: number;
  readonly title: string;
  readonly htmlUrl: string | null;
}> {
  const data = await githubFetch<{
    number?: number;
    title?: string;
    html_url?: string;
  }>(
    token,
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/issues`,
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        ...(input.body?.trim() ? { body: input.body.trim() } : {}),
        ...(input.labels?.length ? { labels: input.labels } : {}),
      }),
    },
  );
  return {
    number: data.number ?? 0,
    title: data.title ?? input.title,
    htmlUrl: data.html_url ?? null,
  };
}
