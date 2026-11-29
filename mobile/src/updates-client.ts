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
};

export async function fetchRecentUpdates(
  limit = 40,
): Promise<readonly ProjectUpdateDto[]> {
  const data = await authedJson<{ updates: ProjectUpdateDto[] }>(
    `/api/updates?limit=${encodeURIComponent(String(limit))}`,
  );
  return data.updates;
}

export async function createGoalUpdateRequest(
  goalId: string,
  body: string,
  progressStatus?: GoalProgressStatus | null,
): Promise<ProjectUpdateDto> {
  const data = await authedJson<{ update: ProjectUpdateDto }>(
    `/api/goals/${encodeURIComponent(goalId)}/updates`,
    {
      method: "POST",
      json: {
        body,
        ...(progressStatus ? { progressStatus } : {}),
      },
    },
  );
  return data.update;
}

export async function createProjectUpdateRequest(
  projectId: string,
  body: string,
): Promise<ProjectUpdateDto> {
  const data = await authedJson<{ update: ProjectUpdateDto }>(
    `/api/projects/${encodeURIComponent(projectId)}/updates`,
    { method: "POST", json: { body } },
  );
  return data.update;
}

export async function deleteUpdateRequest(updateId: string): Promise<void> {
  await authedVoid(`/api/updates/${encodeURIComponent(updateId)}`, {
    method: "DELETE",
  });
}
