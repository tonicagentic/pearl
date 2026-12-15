import { authedJson, authedVoid } from "./http";

export type GoalProgressStatus =
  | "on_track"
  | "ahead"
  | "behind"
  | "at_risk";

export type ProjectUpdateDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly goalTitle: string | null;
  readonly body: string;
  readonly progressStatus: GoalProgressStatus | null;
  readonly createdAt: string;
  /** Only returned by a keyed create, not persisted in the activity feed. */
  readonly parentVersions?: readonly { entity: string; before: number; after: number }[];
};

export async function fetchRecentUpdates(
  limit = 40,
  signal?: AbortSignal,
): Promise<readonly ProjectUpdateDto[]> {
  const data = await authedJson<{ updates: ProjectUpdateDto[] }>(
    `/api/updates?limit=${encodeURIComponent(String(limit))}`,
    { signal },
  );
  return data.updates;
}

export async function createGoalUpdateRequest(
  goalId: string,
  body: string,
  progressStatus?: GoalProgressStatus | null,
  mutationId?: string,
): Promise<ProjectUpdateDto> {
  const data = await authedJson<{ update: ProjectUpdateDto }>(
    `/api/goals/${encodeURIComponent(goalId)}/updates`,
    {
      method: "POST",
      json: {
        body,
        mutationId,
        ...(progressStatus ? { progressStatus } : {}),
      },
    },
  );
  return data.update;
}

export async function createProjectUpdateRequest(
  projectId: string,
  body: string,
  mutationId?: string,
): Promise<ProjectUpdateDto> {
  const data = await authedJson<{ update: ProjectUpdateDto }>(
    `/api/projects/${encodeURIComponent(projectId)}/updates`,
    { method: "POST", json: { body, mutationId } },
  );
  return data.update;
}

export async function deleteUpdateRequest(updateId: string): Promise<void> {
  await authedVoid(`/api/updates/${encodeURIComponent(updateId)}`, {
    method: "DELETE",
  });
}
