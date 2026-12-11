import { and, eq, isNotNull, lte, or } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { issue, projectGoal } from "@/lib/db/schema";

export type DueReminderKind = "task_due" | "task_review" | "goal_target";
export type DueReminderUrgency = "overdue" | "today" | "upcoming";

export type DueReminderItem = {
  readonly id: string;
  readonly kind: DueReminderKind;
  readonly urgency: DueReminderUrgency;
  readonly title: string;
  readonly date: string; // YYYY-MM-DD
  readonly href: string;
  readonly mobileHref: string;
  readonly projectId: string | null;
};

/** Format a Date as YYYY-MM-DD in UTC for calendar-date comparison. */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Add `days` to a YYYY-MM-DD calendar date. */
export function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + days));
  return toIsoDate(dt);
}

export function classifyReminderUrgency(
  targetDate: string,
  todayIso: string,
): DueReminderUrgency {
  if (targetDate < todayIso) return "overdue";
  if (targetDate === todayIso) return "today";
  return "upcoming";
}

const URGENCY_RANK: Record<DueReminderUrgency, number> = {
  overdue: 0,
  today: 1,
  upcoming: 2,
};

export function sortDueReminders(
  items: readonly DueReminderItem[],
): DueReminderItem[] {
  return [...items].sort((a, b) => {
    const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Proactive follow-through query: open tasks with a due or review date
 * arriving within `windowDays` (or overdue), plus active goals approaching
 * their target date.
 */
export async function listDueReminders(
  userId: string,
  options: { readonly todayIso?: string; readonly windowDays?: number } = {},
): Promise<{
  readonly today: string;
  readonly counts: {
    readonly overdue: number;
    readonly today: number;
    readonly upcoming: number;
  };
  readonly items: readonly DueReminderItem[];
}> {
  const todayIso = options.todayIso ?? toIsoDate(new Date());
  const windowDays = Math.min(Math.max(options.windowDays ?? 7, 1), 30);
  const taskCutoff = addCalendarDays(todayIso, windowDays);
  const goalCutoff = addCalendarDays(todayIso, Math.max(windowDays, 14));

  const [openTasks, activeGoals] = await Promise.all([
    db
      .select({
        id: issue.id,
        title: issue.title,
        dueDate: issue.dueDate,
        reviewDate: issue.reviewDate,
        projectId: issue.projectId,
      })
      .from(issue)
      .where(
        and(
          eq(issue.userId, userId),
          eq(issue.status, "open"),
          or(
            and(isNotNull(issue.dueDate), lte(issue.dueDate, taskCutoff)),
            and(isNotNull(issue.reviewDate), lte(issue.reviewDate, taskCutoff)),
          ),
        ),
      ),
    db
      .select({
        id: projectGoal.id,
        title: projectGoal.title,
        targetDate: projectGoal.targetDate,
        projectId: projectGoal.projectId,
      })
      .from(projectGoal)
      .where(
        and(
          eq(projectGoal.userId, userId),
          eq(projectGoal.status, "active"),
          isNotNull(projectGoal.targetDate),
          lte(projectGoal.targetDate, goalCutoff),
        ),
      ),
  ]);

  const raw: DueReminderItem[] = [];

  for (const row of openTasks) {
    if (row.dueDate && row.dueDate <= taskCutoff) {
      raw.push({
        id: `task-due:${row.id}`,
        kind: "task_due",
        urgency: classifyReminderUrgency(row.dueDate, todayIso),
        title: row.title,
        date: row.dueDate,
        href: `/tasks/${row.id}`,
        mobileHref: `/tasks/${row.id}`,
        projectId: row.projectId,
      });
    } else if (row.reviewDate && row.reviewDate <= taskCutoff) {
      raw.push({
        id: `task-review:${row.id}`,
        kind: "task_review",
        urgency: classifyReminderUrgency(row.reviewDate, todayIso),
        title: row.title,
        date: row.reviewDate,
        href: `/tasks/${row.id}`,
        mobileHref: `/tasks/${row.id}`,
        projectId: row.projectId,
      });
    }
  }

  for (const row of activeGoals) {
    if (!row.targetDate) continue;
    raw.push({
      id: `goal-target:${row.id}`,
      kind: "goal_target",
      urgency: classifyReminderUrgency(row.targetDate, todayIso),
      title: row.title,
      date: row.targetDate,
      href: `/goals/${row.id}`,
      mobileHref: `/goals/${row.id}`,
      projectId: row.projectId,
    });
  }

  const items = sortDueReminders(raw);
  const counts = {
    overdue: items.filter((item) => item.urgency === "overdue").length,
    today: items.filter((item) => item.urgency === "today").length,
    upcoming: items.filter((item) => item.urgency === "upcoming").length,
  };

  return { today: todayIso, counts, items };
}
