// Projects + plans client: hits /api/projects with the better-auth session
// credential, same pattern as issues/apps.

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";
import { HttpError } from "./http";
import { hasPendingCore } from "./offline/actions";
import { cached, mergePending, type QuerySource } from "./offline/workspace-read";
import type { ProjectUpdateDto } from "./updates-client";

export type ProjectStatus =
  | "backlog"
  | "planned"
  | "in_progress"
  | "ongoing"
  | "completed"
  | "canceled";

export type ProjectPriority =
  | "none"
  | "urgent"
  | "high"
  | "medium"
  | "low";

export type ProjectLabelColor =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";

export type ProjectLabelDto = {
  readonly id: string;
  readonly name: string;
  readonly color: ProjectLabelColor;
  readonly createdAt: string;
};

export type ProjectDto = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly status: ProjectStatus;
  readonly priority: ProjectPriority;
  readonly startDate: string | null;
  readonly targetDate: string | null;
  /** Curated Lucide icon key; null falls back to a name-hash mark. */
  readonly iconKey: string | null;
  /** Mark color token; null falls back to a name-hash color. */
  readonly color: ProjectLabelColor | null;
  /** Shared Vercel Drive for project sandboxes; null until first provision. */
  readonly driveName: string | null;
  readonly labels: readonly ProjectLabelDto[];
  readonly openIssueCount: number;
  readonly resolvedIssueCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProjectLinkDto = {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly url: string;
  readonly sortOrder: number;
  readonly createdAt: string;
};

export type PlanSummaryDto = {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly updatedAt: string;
};

export type ProjectChatDto = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
};

export type ProjectPinDto = {
  readonly id: string;
  readonly userId: string;
  readonly owner: string;
  readonly name: string;
  readonly fullName: string;
  readonly vercelProjectId: string | null;
  readonly vercelTeamId: string | null;
  readonly expoProjectId: string | null;
  readonly expoUpdateChannel: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProjectIssueDto = {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly status: "open" | "resolved";
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly areaId: string;
  readonly areaName: string;
  readonly projectId: string | null;
  readonly state: "active" | "dormant" | "resolved";
  readonly dueSoon?: boolean;
};

export type ProjectArtifactDto = {
  readonly id: string;
  readonly projectId: string;
  readonly pathname: string;
  readonly title: string;
  readonly sortOrder: number;
  readonly createdAt: string;
};

export type ProjectGoalDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName?: string | null;
  readonly title: string;
  readonly status: "active" | "done";
  readonly progressStatus:
    | "on_track"
    | "ahead"
    | "behind"
    | "at_risk"
    | null;
  readonly targetDate: string | null;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProjectNoteSummaryDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName?: string | null;
  readonly title: string;
  readonly updatedAt: string;
};

export type ProjectAgentDto = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly accent: string;
  readonly markShape: string;
  readonly markTalk: string;
  readonly markBrows: string;
  readonly markGaze: string;
  readonly projectId: string;
  readonly projectName: string | null;
  readonly role: "manager" | "member";
  readonly chatId: string;
  readonly chatTitle: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProjectWorkspaceDto = {
  readonly project: ProjectDto;
  readonly plans: readonly PlanSummaryDto[];
  readonly agents: readonly ProjectAgentDto[];
  readonly chats: readonly ProjectChatDto[];
  readonly pins: readonly ProjectPinDto[];
  readonly issues: readonly ProjectIssueDto[];
  readonly artifacts: readonly ProjectArtifactDto[];
  readonly goals: readonly ProjectGoalDto[];
  readonly notes: readonly ProjectNoteSummaryDto[];
  readonly links: readonly ProjectLinkDto[];
  readonly updates: readonly ProjectUpdateDto[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();

  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  return body.error ?? `Request failed (${response.status}).`;
}

function handleAuth(response: Response): void {
  if (response.status === 401) {
    sessionInvalid();
  }
}

function withLabels(project: ProjectDto): ProjectDto {
  return {
    ...project,
    iconKey: project.iconKey ?? null,
    color: project.color ?? null,
    labels: project.labels ?? [],
    openIssueCount: project.openIssueCount ?? 0,
    resolvedIssueCount: project.resolvedIssueCount ?? 0,
  };
}

export async function fetchProjects(source?: QuerySource): Promise<readonly ProjectDto[]> {
  const response = await fetch(`${AGENT_URL}/api/projects`, {
    headers: authHeaders(),
    signal: source?.signal,
  });

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { projects: ProjectDto[] };
  const local = cached<readonly ProjectDto[]>(source, ["projects"]);
  const projects = mergePending("project", data.projects.map(withLabels), local);
  if (!local || !hasPendingCore("task")) return projects;
  const byId = new Map(local.map((row) => [row.id, row]));
  return projects.map((row) => {
    const previous = byId.get(row.id);
    return previous ? {
      ...row,
      openIssueCount: previous.openIssueCount,
      resolvedIssueCount: previous.resolvedIssueCount,
    } : row;
  });
}

export async function createProjectRequest(input: {
  readonly name: string;
  readonly instructions?: string;
  readonly iconKey?: string | null;
  readonly color?: ProjectLabelColor | null;
}, headers?: Record<string,string>): Promise<ProjectDto> {
  const response = await fetch(`${AGENT_URL}/api/projects`, {
    method: "POST",
    headers: { ...authHeaders(), ...headers },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { project: ProjectDto };
  return withLabels(data.project);
}

export async function fetchProjectWorkspace(
  id: string,
  signal?: AbortSignal,
): Promise<ProjectWorkspaceDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(id)}`,
    { headers: authHeaders(), signal },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as ProjectWorkspaceDto;
  return {
    ...data,
    project: withLabels(data.project),
    agents: data.agents ?? [],
    pins: data.pins ?? [],
    issues: data.issues ?? [],
    artifacts: data.artifacts ?? [],
    goals: data.goals ?? [],
    notes: data.notes ?? [],
    links: data.links ?? [],
    updates: data.updates ?? [],
  };
}

export async function updateProjectRequest(
  id: string,
  input: {
    readonly name?: string;
    readonly instructions?: string;
    readonly status?: ProjectStatus;
    readonly priority?: ProjectPriority;
    readonly startDate?: string | null;
    readonly targetDate?: string | null;
    readonly iconKey?: string | null;
    readonly color?: ProjectLabelColor | null;
  },
  headers?: Record<string,string>,
): Promise<ProjectDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { ...authHeaders(), ...headers },
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { project: ProjectDto };
  return withLabels(data.project);
}

export async function fetchProjectLabels(source?: QuerySource): Promise<
  readonly ProjectLabelDto[]
> {
  const response = await fetch(`${AGENT_URL}/api/project-labels`, {
    headers: authHeaders(),
    signal: source?.signal,
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  const data = (await response.json()) as { labels: ProjectLabelDto[] };
  return data.labels;
}

export async function createProjectLabelRequest(input: {
  readonly name: string;
  readonly color?: ProjectLabelColor;
}): Promise<ProjectLabelDto> {
  const response = await fetch(`${AGENT_URL}/api/project-labels`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  const data = (await response.json()) as { label: ProjectLabelDto };
  return data.label;
}

export async function deleteProjectLabelRequest(labelId: string): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/project-labels/${encodeURIComponent(labelId)}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    },
  );
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
}

export async function setProjectLabelsRequest(
  projectId: string,
  input:
    | { readonly labelIds: readonly string[] }
    | { readonly addLabelId: string }
    | { readonly removeLabelId: string },
): Promise<readonly ProjectLabelDto[]> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/labels`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  const data = (await response.json()) as { labels: ProjectLabelDto[] };
  return data.labels;
}

export async function deleteProjectRequest(id: string, headers?: Record<string,string>): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { ...authHeaders(), ...headers },
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
}

export async function linkProjectPinRequest(
  projectId: string,
  input:
    | { readonly pinId: string }
    | {
        readonly owner: string;
        readonly name: string;
        readonly fullName?: string;
        readonly vercelProjectId?: string | null;
        readonly vercelTeamId?: string | null;
        readonly expoProjectId?: string | null;
        readonly expoUpdateChannel?: string | null;
      },
): Promise<ProjectPinDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/pins`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { pin: ProjectPinDto };
  return data.pin;
}

export async function unlinkProjectPinRequest(
  projectId: string,
  pinId: string,
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/pins/${encodeURIComponent(pinId)}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
}

export async function linkProjectArtifactRequest(
  projectId: string,
  pathname: string,
): Promise<ProjectArtifactDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/artifacts`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ pathname }),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { artifact: ProjectArtifactDto };
  return data.artifact;
}

export async function unlinkProjectArtifactRequest(
  projectId: string,
  artifactId: string,
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
}

export async function createProjectFileRequest(
  projectId: string,
  input: { readonly title: string; readonly markdown?: string; readonly slug?: string },
): Promise<ProjectArtifactDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/files`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { artifact: ProjectArtifactDto };
  return data.artifact;
}

export async function fetchProjectFileContent(
  projectId: string,
  artifactId: string,
  signal?: AbortSignal,
): Promise<{
  readonly artifact: ProjectArtifactDto;
  readonly content: string;
  readonly path: string;
}> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifactId)}`,
    { headers: authHeaders(), signal },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const file = (await response.json()) as {
    artifact: ProjectArtifactDto;
    content: string;
    path: string;
  };
  if (typeof file.content !== "string") throw new Error("File content unavailable.");
  return file;
}

export async function updateProjectFileRequest(
  projectId: string,
  artifactId: string,
  input: { readonly title?: string; readonly content?: string },
): Promise<{
  readonly artifact: ProjectArtifactDto;
  readonly content: string;
  readonly path: string;
}> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifactId)}`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  return (await response.json()) as {
    artifact: ProjectArtifactDto;
    content: string;
    path: string;
  };
}

export async function carryOutProjectFileRequest(
  projectId: string,
  artifactId: string,
): Promise<{ readonly chatId: string; readonly projectId: string }> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifactId)}`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ op: "carryOut" }),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new Error(await readError(response));
  }

  return (await response.json()) as {
    chatId: string;
    projectId: string;
  };
}

export async function createProjectGoalRequest(
  projectId: string,
  input: {
    readonly title: string;
    readonly targetDate?: string | null;
    readonly notes?: string | null;
  },
): Promise<ProjectGoalDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/goals`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new Error(await readError(response));
  }

  const data = (await response.json()) as { goal: ProjectGoalDto };
  return data.goal;
}

export async function updateProjectGoalRequest(
  projectId: string,
  goalId: string,
  input: {
    readonly title?: string;
    readonly status?: "active" | "done";
    readonly targetDate?: string | null;
    readonly notes?: string | null;
  },
): Promise<ProjectGoalDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new Error(await readError(response));
  }

  const data = (await response.json()) as { goal: ProjectGoalDto };
  return data.goal;
}

export async function deleteProjectGoalRequest(
  projectId: string,
  goalId: string,
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/goals/${encodeURIComponent(goalId)}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new Error(await readError(response));
  }
}

export async function createProjectLinkRequest(
  projectId: string,
  input: { readonly title: string; readonly url: string; readonly mutationId?: string },
): Promise<ProjectLinkDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/links`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { link: ProjectLinkDto };
  return data.link;
}

export async function updateProjectLinkRequest(
  projectId: string,
  linkId: string,
  input: { readonly title?: string; readonly url?: string },
): Promise<ProjectLinkDto> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/links/${encodeURIComponent(linkId)}`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }

  const data = (await response.json()) as { link: ProjectLinkDto };
  return data.link;
}

export async function deleteProjectLinkRequest(
  projectId: string,
  linkId: string,
): Promise<void> {
  const response = await fetch(
    `${AGENT_URL}/api/projects/${encodeURIComponent(projectId)}/links/${encodeURIComponent(linkId)}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    },
  );

  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
}

