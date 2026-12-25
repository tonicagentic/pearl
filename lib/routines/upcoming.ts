import {
  addCalendarDays,
  nextOccurrenceOnOrAfter,
  type ListCadence,
  type ListSchedule,
} from "@/lib/lists/schedule";

/** Inclusive window: today through this many days later. */
export const UPCOMING_WINDOW_DAYS = 30;

export type UpcomingRoutine = {
  readonly id: string;
  readonly name: string;
  readonly areaId: string;
  readonly areaName: string;
  readonly cadence: string | null;
  readonly weekday: number | null;
  readonly monthDay: number | null;
  readonly month: number | null;
  readonly openIssueId: string | null;
  readonly openIssueDue: string | null;
};

export type UpcomingRoutineOccurrence = {
  readonly id: string;
  readonly routineId: string;
  readonly routineName: string;
  readonly areaId: string;
  readonly areaName: string;
  /** YYYY-MM-DD due date. */
  readonly due: string;
  /** Set when this date is the routine's open task. */
  readonly openIssueId: string | null;
};

function isCadence(value: string | null): value is ListCadence {
  return (
    value === "daily" ||
    value === "weekly" ||
    value === "monthly" ||
    value === "quarterly" ||
    value === "yearly"
  );
}

function dateOnly(value: string | null): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function scheduleOf(routine: UpcomingRoutine): ListSchedule | null {
  if (!isCadence(routine.cadence)) return null;
  return {
    cadence: routine.cadence,
    weekday: routine.weekday,
    monthDay: routine.monthDay,
    month: routine.month,
  };
}

/**
 * Every routine occurrence due from `today` through the next 30 days.
 * An open task is attached when its due date is that occurrence.
 */
export function upcomingRoutines(
  routines: readonly UpcomingRoutine[],
  today: string,
  days = UPCOMING_WINDOW_DAYS,
): UpcomingRoutineOccurrence[] {
  const end = addCalendarDays(today, days);
  const rows: UpcomingRoutineOccurrence[] = [];

  for (const routine of routines) {
    const schedule = scheduleOf(routine);
    if (!schedule) continue;
    const openDue = dateOnly(routine.openIssueDue);
    const seen = new Set<string>();
    let cursor = today;
    while (true) {
      const due = nextOccurrenceOnOrAfter(schedule, cursor);
      if (!due || due > end) break;
      seen.add(due);
      rows.push(rowFor(routine, due, openDue));
      cursor = addCalendarDays(due, 1);
    }
    if (
      openDue &&
      routine.openIssueId &&
      openDue >= today &&
      openDue <= end &&
      !seen.has(openDue)
    ) {
      rows.push(rowFor(routine, openDue, openDue));
    }
  }

  rows.sort(
    (left, right) =>
      left.due.localeCompare(right.due) ||
      left.routineName.localeCompare(right.routineName) ||
      left.areaName.localeCompare(right.areaName),
  );
  return rows;
}

function rowFor(
  routine: UpcomingRoutine,
  due: string,
  openDue: string | null,
): UpcomingRoutineOccurrence {
  return {
    id: `${routine.id}:${due}`,
    routineId: routine.id,
    routineName: routine.name,
    areaId: routine.areaId,
    areaName: routine.areaName,
    due,
    openIssueId: openDue === due ? routine.openIssueId : null,
  };
}
