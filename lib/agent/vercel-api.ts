/**
 * Thin Vercel REST helpers for the session-free local chat path.
 * Covers the high-value reads from the eve MCP readonly allowlist
 * (teams, projects, deployments, domains). Tokens from Connect — never stored.
 */

import { resolveVercelGrantContext } from "@/lib/connections/vercel-account";
import { getVercelUserToken } from "@/lib/connections/tokens";
import {
  createVercelFetch,
  listProjectDeployments,
  listProjectDomains,
} from "@/lib/workbench/vercel-client";

const VERCEL_API = "https://api.vercel.com";

/** Resolve a Vercel bearer for the signed-in user, or a clear error object. */
export async function resolveVercelToken(userId: string): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const token = await getVercelUserToken(userId);
    return { ok: true, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Vercel token unavailable. Connect Vercel in Settings.",
    };
  }
}

export async function listVercelTeams(token: string): Promise<{
  readonly username: string | null;
  readonly teams: readonly {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
  }[];
  readonly truncated: boolean;
}> {
  const ctx = await resolveVercelGrantContext({ token });
  if (!ctx.connected) {
    throw new Error(ctx.message);
  }
  return {
    username: ctx.username,
    teams: ctx.teams,
    truncated: ctx.teamsTruncated,
  };
}

export async function listVercelProjects(
  token: string,
  input: {
    readonly teamId?: string | null;
    readonly limit?: number | null;
  } = {},
): Promise<{
  readonly projects: readonly {
    readonly id: string;
    readonly name: string;
    readonly framework: string | null;
    readonly updatedAt: number | null;
  }[];
}> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const url = new URL(`${VERCEL_API}/v9/projects`);
  url.searchParams.set("limit", String(limit));
  if (input.teamId?.trim()) {
    url.searchParams.set("teamId", input.teamId.trim());
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Vercel list projects → ${res.status}: ${detail}`);
  }
  const data = (await res.json()) as {
    projects?: Array<{
      id?: string;
      name?: string;
      framework?: string | null;
      updatedAt?: number | null;
    }>;
  };
  return {
    projects: (data.projects ?? [])
      .filter((p) => typeof p.id === "string" && typeof p.name === "string")
      .map((p) => ({
        id: p.id!,
        name: p.name!,
        framework: p.framework ?? null,
        updatedAt: p.updatedAt ?? null,
      })),
  };
}

export async function getVercelProject(
  token: string,
  input: {
    readonly projectId: string;
    readonly teamId?: string | null;
  },
): Promise<{
  readonly id: string;
  readonly name: string;
  readonly framework: string | null;
  readonly updatedAt: number | null;
  readonly link: unknown;
}> {
  const url = new URL(
    `${VERCEL_API}/v9/projects/${encodeURIComponent(input.projectId.trim())}`,
  );
  if (input.teamId?.trim()) {
    url.searchParams.set("teamId", input.teamId.trim());
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Vercel get project → ${res.status}: ${detail}`);
  }
  const data = (await res.json()) as {
    id?: string;
    name?: string;
    framework?: string | null;
    updatedAt?: number | null;
    link?: unknown;
  };
  return {
    id: data.id ?? input.projectId,
    name: data.name ?? "",
    framework: data.framework ?? null,
    updatedAt: data.updatedAt ?? null,
    link: data.link ?? null,
  };
}

export async function listVercelDeployments(
  token: string,
  input: {
    readonly projectId: string;
    readonly teamId?: string | null;
    readonly limit?: number | null;
  },
) {
  const vercelFetch = createVercelFetch(token);
  return listProjectDeployments(vercelFetch, {
    projectId: input.projectId,
    teamId: input.teamId,
    limit: input.limit ?? 10,
  });
}

export async function getVercelDeployment(
  token: string,
  input: {
    readonly deploymentId: string;
    readonly teamId?: string | null;
  },
): Promise<{
  readonly uid: string;
  readonly url: string | null;
  readonly state: string | null;
  readonly target: string | null;
  readonly createdAt: number | null;
  readonly projectId: string | null;
}> {
  const url = new URL(
    `${VERCEL_API}/v13/deployments/${encodeURIComponent(input.deploymentId.trim())}`,
  );
  if (input.teamId?.trim()) {
    url.searchParams.set("teamId", input.teamId.trim());
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Vercel get deployment → ${res.status}: ${detail}`);
  }
  const data = (await res.json()) as {
    uid?: string;
    id?: string;
    url?: string;
    readyState?: string;
    state?: string;
    target?: string | null;
    createdAt?: number;
    created?: number;
    projectId?: string;
  };
  const uid = data.uid ?? data.id ?? input.deploymentId;
  const host = data.url ?? null;
  return {
    uid,
    url: host ? (host.startsWith("http") ? host : `https://${host}`) : null,
    state: data.readyState ?? data.state ?? null,
    target: data.target ?? null,
    createdAt: data.createdAt ?? data.created ?? null,
    projectId: data.projectId ?? null,
  };
}

export async function listVercelProjectDomains(
  token: string,
  input: {
    readonly projectId: string;
    readonly teamId?: string | null;
  },
) {
  const vercelFetch = createVercelFetch(token);
  return listProjectDomains(vercelFetch, {
    projectId: input.projectId,
    teamId: input.teamId,
  });
}
