import { authedJson, authedVoid } from "./http";
import { cached, mergePending, type QuerySource } from "./offline/workspace-read";
import type { IssueDto } from "./issues-client";
import type { ProjectUpdateDto } from "./updates-client";

export type GoalProgressStatus =
  | "on_track"
  | "ahead"
  | "behind"
  | "at_risk";

export type GoalDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly title: string;
  readonly status: "active" | "done";
  readonly progressStatus: GoalProgressStatus | null;
  readonly targetDate: string | null;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type GoalChatDto = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
};

export type GoalNoteSummaryDto = {
  readonly id: string;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly goalId: string | null;
  readonly title: string;
  readonly updatedAt: string;
};

export type GoalWorkspaceDto = {
  readonly goal: GoalDto;
  readonly tasks: readonly IssueDto[];
  readonly chats: readonly GoalChatDto[];
  readonly notes: readonly GoalNoteSummaryDto[];
  readonly updates: readonly ProjectUpdateDto[];
};

export async function fetchAllGoals(source?: QuerySource): Promise<readonly GoalDto[]> {
  const data = await authedJson<{ goals: GoalDto[] }>("/api/goals", { signal: source?.signal });
  return mergePending("goal", data.goals, cached(source, ["goals"]));
}

export async function fetchGoalWorkspace(
  goalId: string,
  signal?: AbortSignal,
): Promise<GoalWorkspaceDto> {
  const data = await authedJson<GoalWorkspaceDto>(
    `/api/goals/${encodeURIComponent(goalId)}`,
    { signal },
  );
  return { ...data, updates: data.updates ?? [] };
}

export type GoalStatusSummaryDto = {
  readonly progressStatus: GoalProgressStatus | null;
  readonly overview: string;
};

/** Latest progress status + LLM overview of recent activity. */
export async function fetchGoalStatusSummary(
  goalId: string,
): Promise<GoalStatusSummaryDto> {
  return authedJson<GoalStatusSummaryDto>(
    `/api/goals/${encodeURIComponent(goalId)}/status-summary`,
  );
}

export async function createGoalRequest(input: {
  readonly title: string;
  readonly projectId?: string | null;
  readonly targetDate?: string | null;
  readonly notes?: string | null;
}, headers?: Record<string,string>): Promise<GoalDto> {
  const data = await authedJson<{ goal: GoalDto }>("/api/goals", {
    method: "POST",
    headers,
    json: input,
  });
  return data.goal;
}

export async function updateGoalRequest(
  goalId: string,
  input: {
    readonly title?: string;
    readonly status?: "active" | "done";
    readonly targetDate?: string | null;
    readonly notes?: string | null;
    readonly projectId?: string | null;
  },
  headers?: Record<string,string>,
): Promise<GoalDto> {
  const data = await authedJson<{ goal: GoalDto }>(
    `/api/goals/${encodeURIComponent(goalId)}`,
    { method: "PATCH", json: input, headers },
  );
  return data.goal;
}

export async function deleteGoalRequest(goalId: string, headers?: Record<string,string>): Promise<void> {
  await authedVoid(`/api/goals/${encodeURIComponent(goalId)}`, {
    method: "DELETE",
    headers,
  });
}