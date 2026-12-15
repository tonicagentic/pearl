// Tasks (issues) data client for the mobile app: hits the web app's /api/issues
// routes with the same better-auth credential the eve transport uses.

import { AGENT_URL, getAuthCookie } from './eve-transport';
import { sessionInvalid } from './session-store';
import { HttpError } from "./http";
import { cached, mergePending, type QuerySource } from "./offline/workspace-read";
import { currentStore, getLocal, putLocal, removeLocal } from "./offline/store";

export type IssueState = 'active' | 'dormant' | 'resolved';

export type IssueDto = {
  id: string;
  title: string;
  description: string | null;
  status: 'open' | 'resolved';
  dueDate: string | null;
  reviewDate: string | null;
  createdAt: string;
  updatedAt?: string;
  resolvedAt: string | null;
  areaId: string;
  areaName: string;
  projectId: string | null;
  goalId?: string | null;
  state: IssueState;
  dueSoon?: boolean;
  completionNote?: string | null;
};

export type AreaTreeNode = {
  readonly id: string;
  readonly name: string;
  readonly children: readonly AreaTreeNode[];
};

export type IssuesPayload = {
  viewer: { id: string; name: string; email: string };
  issues: IssueDto[];
  options: { id: string; label: string }[];
  /** Life-area tree from GET /api/issues (used for Finances subtree filters). */
  tree?: readonly AreaTreeNode[];
};

/** Default area for mobile-created tasks (areas stay in DB, hidden from UI). */
export const DEFAULT_TASK_AREA = 'Inbox';

/** Collect area ids for a named root and every descendant (e.g. Finances). */
export function collectAreaSubtreeIds(
  tree: readonly AreaTreeNode[] | undefined,
  rootName: string,
): Set<string> {
  const ids = new Set<string>();
  if (!tree || !rootName.trim()) return ids;

  const walk = (node: AreaTreeNode) => {
    ids.add(node.id);
    for (const child of node.children) walk(child);
  };

  const find = (nodes: readonly AreaTreeNode[]): AreaTreeNode | null => {
    for (const node of nodes) {
      if (node.name === rootName) return node;
      const nested = find(node.children);
      if (nested) return nested;
    }
    return null;
  };

  const root = find(tree);
  if (root) walk(root);
  return ids;
}

const FINANCES_LEAF_NAMES = new Set([
  "Finances",
  "Budget",
  "Taxes",
  "Investments",
]);

export function issuesInAreaSubtree(
  issues: readonly IssueDto[],
  tree: readonly AreaTreeNode[] | undefined,
  rootName: string,
): IssueDto[] {
  const ids = collectAreaSubtreeIds(tree, rootName);
  if (ids.size > 0) {
    return issues.filter((issue) => ids.has(issue.areaId));
  }
  // Fallback when the area tree is missing from a cached payload.
  if (rootName === "Finances") {
    return issues.filter((issue) => FINANCES_LEAF_NAMES.has(issue.areaName));
  }
  return issues.filter((issue) => issue.areaName === rootName);
}

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();

  return {
    'content-type': 'application/json',
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function postIssueOp(
  body: Record<string, unknown>,
  headers?: Record<string,string>,
): Promise<{ response: Response; json: { error?: string; issue?: IssueDto; deleted?: boolean; id?: string } }> {
  const response = await fetch(`${AGENT_URL}/api/issues`, {
    method: 'POST',
    headers: { ...authHeaders(), ...headers },
    body: JSON.stringify(body),
  });

  const json = (await response.json().catch(() => ({}))) as {
    error?: string;
    issue?: IssueDto;
    deleted?: boolean;
    id?: string;
  };

  if (response.status === 401) {
    sessionInvalid();
  }

  if (!response.ok) throw new HttpError(json.error ?? `Request failed (${response.status}).`, response.status, json);
  return { response, json };
}

export async function fetchIssues(source?: QuerySource): Promise<IssuesPayload> {
  const store = currentStore();
  const credential = getAuthCookie();
  const stage = "tasks:download";
  type Page = IssuesPayload & { nextCursor?: string | null };
  const saved = store && getLocal<Page>(stage);
  let cursor = saved?.nextCursor;
  const rows = new Map(saved?.issues.map(row => [row.id,row]));
  let data: Page;
  do {
    const page = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const response = await fetch(`${AGENT_URL}/api/issues?all=1${page}`, {
      headers: authHeaders(),
      signal: source?.signal,
    });
    if (!response.ok) {
      if (response.status === 401 && getAuthCookie() === credential) sessionInvalid();
      if (response.status === 400 && store && store === currentStore()) removeLocal(stage);
      throw new HttpError(`Failed to load tasks (${response.status}).`,response.status,null);
    }
    data = await response.json() as Page;
    if (source?.signal?.aborted || currentStore() !== store || getAuthCookie() !== credential) {
      throw new Error("Task download cancelled.");
    }
    if (cursor && cursor === data.nextCursor) throw new Error("Invalid task history cursor.");
    for (const row of data.issues) rows.set(row.id,row);
    cursor = data.nextCursor;
    if (store && cursor) putLocal(stage,{...data,issues:[...rows.values()]});
  } while (cursor);
  if (store && getLocal(stage)) removeLocal(stage);
  const local = cached<IssuesPayload>(source, ["tasks"]);
  return { ...data, issues: mergePending("task", [...rows.values()], local?.issues) };
}

export type CreateIssueInput = {
  readonly title: string;
  readonly areaName?: string;
  readonly description?: string;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
  readonly dueDate?: string | null;
  readonly reviewDate?: string | null;
};

export async function fetchIssueRequest(id: string): Promise<IssueDto> {
  const { response, json } = await postIssueOp({
    op: 'get',
    id,
  });

  if (!response.ok || !json.issue) {
    throw new Error(json.error ?? `Failed to load the task (${response.status}).`);
  }

  return json.issue;
}

function normalizeIssueDto(issue: IssueDto): IssueDto {
  const toIso = (value: string | null | undefined): string | null => {
    if (value == null) return null;
    if (typeof value === "string") return value;
    try {
      return new Date(value as unknown as string).toISOString();
    } catch {
      return null;
    }
  };

  return {
    ...issue,
    createdAt: toIso(issue.createdAt) ?? new Date().toISOString(),
    resolvedAt: toIso(issue.resolvedAt),
    state:
      issue.state ??
      (issue.status === "resolved"
        ? "resolved"
        : issue.reviewDate &&
            issue.reviewDate > new Date().toISOString().slice(0, 10)
          ? "dormant"
          : "active"),
  };
}

export async function createIssueRequest(input: CreateIssueInput, headers?: Record<string,string>): Promise<IssueDto> {
  const { response, json } = await postIssueOp({
    op: 'create',
    ...input,
    areaName: input.areaName?.trim() || DEFAULT_TASK_AREA,
  }, headers);

  if (!response.ok || !json.issue) {
    throw new Error(json.error ?? `Failed to create the task (${response.status}).`);
  }

  return normalizeIssueDto(json.issue);
}

export async function setIssueResolvedRequest(
  id: string,
  resolved: boolean,
  headers?: Record<string, string>,
  completionNote?: string,
): Promise<IssueDto> {
  const { response, json } = await postIssueOp({
    op: resolved ? "resolve" : "reopen",
    id,
    ...(resolved && completionNote !== undefined ? { completionNote } : {}),
  }, headers);

  if (!response.ok || !json.issue) {
    throw new Error(json.error ?? `Failed to update the task (${response.status}).`);
  }

  return json.issue;
}

export type UpdateIssueInput = {
  readonly title?: string;
  readonly description?: string | null;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
  readonly dueDate?: string | null;
  readonly reviewDate?: string | null;
};

export async function updateIssueRequest(
  id: string,
  input: UpdateIssueInput,
  headers?: Record<string,string>,
): Promise<IssueDto> {
  const { response, json } = await postIssueOp({
    op: 'update',
    id,
    ...input,
  }, headers);

  if (!response.ok || !json.issue) {
    throw new Error(json.error ?? `Failed to update the task (${response.status}).`);
  }

  return json.issue;
}

export async function deleteIssueRequest(id: string, headers?: Record<string,string>): Promise<void> {
  const { response, json } = await postIssueOp({
    op: 'delete',
    id,
  }, headers);

  if (!response.ok || !json.deleted) {
    throw new Error(json.error ?? `Failed to delete the task (${response.status}).`);
  }
}
