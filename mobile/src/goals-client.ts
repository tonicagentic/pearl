import { authedJson, authedVoid } from "./http";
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

export async function fetchAllGoals(): Promise<readonly GoalDto[]> {
  const data = await authedJson<{ goals: GoalDto[] }>("/api/goals");
  return data.goals;
}

export async function fetchGoalWorkspace(
  goalId: string,
): Promise<GoalWorkspaceDto> {
  const data = await authedJson<GoalWorkspaceDto>(
    `/api/goals/${encodeURIComponent(goalId)}`,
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
}): Promise<GoalDto> {
  const data = await authedJson<{ goal: GoalDto }>("/api/goals", {
    method: "POST",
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
): Promise<GoalDto> {
  const data = await authedJson<{ goal: GoalDto }>(
    `/api/goals/${encodeURIComponent(goalId)}`,
    { method: "PATCH", json: input },
  );
  return data.goal;
}

export async function deleteGoalRequest(goalId: string): Promise<void> {
  await authedVoid(`/api/goals/${encodeURIComponent(goalId)}`, {
    method: "DELETE",
  });
}