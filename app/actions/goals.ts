"use server";

import { revalidatePath } from "next/cache";

import {
  createGoal,
  deleteGoal,
  getGoal,
  listAllGoals,
  updateGoal,
} from "@/lib/db/project-goals";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);
  if (!viewer || setup.storageMode !== "database") {
    throw new Error("Sign in with durable storage to manage goals.");
  }
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  return viewer;
}

function revalidateGoals(goalId?: string, projectId?: string | null) {
  revalidatePath("/goals");
  if (goalId) revalidatePath(`/goals/${goalId}`);
  if (projectId) revalidatePath(`/projects/${projectId}`);
}

export async function listGoalsAction() {
  const viewer = await requireViewer();
  return listAllGoals(viewer.id);
}

export async function createGoalAction(input: {
  readonly title: string;
  readonly projectId?: string | null;
  readonly targetDate?: string | null;
  readonly notes?: string | null;
}) {
  const viewer = await requireViewer();
  const goal = await createGoal(viewer.id, input);
  revalidateGoals(goal.id, goal.projectId);
  return goal;
}

export async function updateGoalAction(
  goalId: string,
  input: {
    readonly title?: string;
    readonly projectId?: string | null;
    readonly targetDate?: string | null;
    readonly notes?: string | null;
    readonly status?: "active" | "done";
  },
) {
  const viewer = await requireViewer();
  const existing = await getGoal(viewer.id, goalId);
  if (!existing) throw new Error("Unknown goal.");
  const goal = await updateGoal(viewer.id, goalId, input);
  if (!goal) throw new Error("Unknown goal.");
  revalidateGoals(goal.id, goal.projectId ?? existing.projectId);
  return goal;
}

export async function deleteGoalAction(goalId: string) {
  const viewer = await requireViewer();
  const existing = await getGoal(viewer.id, goalId);
  if (!existing) throw new Error("Unknown goal.");
  await deleteGoal(viewer.id, goalId);
  revalidateGoals(undefined, existing.projectId);
  return { ok: true as const };
}
