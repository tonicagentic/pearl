import { format } from "date-fns";

import { formatMoney } from "@/lib/finance/money";
import { prisma } from "@/lib/finance/prisma";

export type MoneyGoalKind = "save" | "spend";

export type MoneyGoalPayload = {
  id: string;
  name: string;
  kind: MoneyGoalKind;
  targetAmount: number;
  targetAmountLabel: string;
  fundedAmount: number;
  fundedAmountLabel: string;
  progressPercent: number;
  targetDate: string | null;
  targetDateLabel: string | null;
  monthlySetAside: number;
  monthlySetAsideLabel: string;
  priority: number;
  isActive: boolean;
  categoryId: string | null;
  notes: string | null;
};

function toPayload(g: {
  id: string;
  name: string;
  kind: string;
  targetAmount: number;
  fundedAmount: number;
  targetDate: Date | null;
  monthlySetAside: number;
  priority: number;
  isActive: boolean;
  categoryId: string | null;
  notes: string | null;
}): MoneyGoalPayload {
  const target = Math.max(0, g.targetAmount);
  const funded = Math.max(0, g.fundedAmount);
  const progressPercent =
    target > 0 ? Math.min(100, Math.round((funded / target) * 100)) : 0;
  return {
    id: g.id,
    name: g.name,
    kind: g.kind === "spend" ? "spend" : "save",
    targetAmount: target,
    targetAmountLabel: formatMoney(target),
    fundedAmount: funded,
    fundedAmountLabel: formatMoney(funded),
    progressPercent,
    targetDate: g.targetDate?.toISOString() ?? null,
    targetDateLabel: g.targetDate ? format(g.targetDate, "MMM d, yyyy") : null,
    monthlySetAside: Math.max(0, g.monthlySetAside),
    monthlySetAsideLabel: formatMoney(Math.max(0, g.monthlySetAside)),
    priority: g.priority,
    isActive: g.isActive,
    categoryId: g.categoryId,
    notes: g.notes,
  };
}

export async function listMoneyGoals(opts?: { activeOnly?: boolean }) {
  const goals = await prisma.moneyGoal.findMany({
    where: opts?.activeOnly === false ? undefined : { isActive: true },
    orderBy: [{ priority: "asc" }, { name: "asc" }],
  });
  return goals.map(toPayload);
}

export type CreateMoneyGoalInput = {
  name: string;
  kind?: MoneyGoalKind;
  targetAmount: number;
  fundedAmount?: number;
  targetDate?: string | null;
  monthlySetAside?: number;
  priority?: number;
  categoryId?: string | null;
  notes?: string | null;
};

export async function createMoneyGoal(input: CreateMoneyGoalInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const targetAmount = Number(input.targetAmount);
  if (!Number.isFinite(targetAmount) || targetAmount < 0) {
    throw new Error("targetAmount must be a non-negative number");
  }
  const fundedAmount = Number(input.fundedAmount ?? 0);
  const monthlySetAside = Number(input.monthlySetAside ?? 0);
  const goal = await prisma.moneyGoal.create({
    data: {
      name,
      kind: input.kind === "spend" ? "spend" : "save",
      targetAmount,
      fundedAmount: Number.isFinite(fundedAmount) ? Math.max(0, fundedAmount) : 0,
      monthlySetAside: Number.isFinite(monthlySetAside)
        ? Math.max(0, monthlySetAside)
        : 0,
      priority: Number.isFinite(Number(input.priority))
        ? Math.trunc(Number(input.priority))
        : 0,
      targetDate: input.targetDate ? new Date(input.targetDate) : null,
      categoryId: input.categoryId?.trim() || null,
      notes: input.notes?.trim() || null,
    },
  });
  return toPayload(goal);
}

export type PatchMoneyGoalInput = {
  name?: string;
  kind?: MoneyGoalKind;
  targetAmount?: number;
  fundedAmount?: number;
  targetDate?: string | null;
  monthlySetAside?: number;
  priority?: number;
  isActive?: boolean;
  categoryId?: string | null;
  notes?: string | null;
};

export async function patchMoneyGoal(id: string, input: PatchMoneyGoalInput) {
  const data: {
    name?: string;
    kind?: string;
    targetAmount?: number;
    fundedAmount?: number;
    targetDate?: Date | null;
    monthlySetAside?: number;
    priority?: number;
    isActive?: boolean;
    categoryId?: string | null;
    notes?: string | null;
  } = {};

  if (input.name !== undefined) data.name = input.name.trim();
  if (input.kind !== undefined) {
    data.kind = input.kind === "spend" ? "spend" : "save";
  }
  if (input.targetAmount !== undefined) {
    data.targetAmount = Math.max(0, Number(input.targetAmount));
  }
  if (input.fundedAmount !== undefined) {
    data.fundedAmount = Math.max(0, Number(input.fundedAmount));
  }
  if (input.monthlySetAside !== undefined) {
    data.monthlySetAside = Math.max(0, Number(input.monthlySetAside));
  }
  if (input.priority !== undefined) {
    data.priority = Math.trunc(Number(input.priority));
  }
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.targetDate !== undefined) {
    data.targetDate = input.targetDate ? new Date(input.targetDate) : null;
  }
  if (input.categoryId !== undefined) {
    data.categoryId = input.categoryId?.trim() || null;
  }
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

  const goal = await prisma.moneyGoal.update({ where: { id }, data });
  return toPayload(goal);
}
