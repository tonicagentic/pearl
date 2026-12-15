/** Calendar helpers for reusable task-list schedules. */

export const LISTS_TIME_ZONE = "America/Los_Angeles";

export type ListCadence =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "yearly";

export type ListSchedule = {
  readonly cadence: ListCadence | null;
  /** 0 = Sunday … 6 = Saturday; used when cadence is weekly. */
  readonly weekday: number | null;
  /** 1–28; used when cadence is monthly, quarterly, or yearly. */
  readonly monthDay: number | null;
  /** 1–12. Yearly month, or the quarterly cycle's anchor month. */
  readonly month?: number | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today as YYYY-MM-DD in the given IANA time zone. */
export function todayInTimeZone(
  timeZone: string = LISTS_TIME_ZONE,
  now: Date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error(`Could not format date in ${timeZone}.`);
  }

  return `${year}-${month}-${day}`;
}

/**
 * Weekday of `now` in the given time zone.
 * 0 = Sunday … 6 = Saturday (matches JS `Date#getUTCDay` numbering).
 */
export function weekdayInTimeZone(
  timeZone: string = LISTS_TIME_ZONE,
  now: Date = new Date(),
): number {
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
  }).format(now);

  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const day = map[label];
  if (day === undefined) {
    throw new Error(`Unexpected weekday label ${label} in ${timeZone}.`);
  }
  return day;
}

/** Day-of-month (1–31) from a YYYY-MM-DD string. */
export function dayOfMonthFromIso(isoDate: string): number {
  if (!ISO_DATE.test(isoDate)) {
    throw new Error(`Expected YYYY-MM-DD, got ${isoDate}.`);
  }
  return Number(isoDate.slice(8, 10));
}

/**
 * Whether a list's schedule should spawn on the given calendar day.
 * Manual lists (`cadence === null`) never match — use an explicit spawn.
 */
export function isScheduleDue(
  schedule: ListSchedule,
  todayIso: string,
  weekday: number,
): boolean {
  if (schedule.cadence === null) {
    return false;
  }

  if (schedule.cadence === "daily") {
    return true;
  }

  if (schedule.cadence === "weekly") {
    return (
      typeof schedule.weekday === "number" &&
      schedule.weekday >= 0 &&
      schedule.weekday <= 6 &&
      schedule.weekday === weekday
    );
  }

  if (schedule.cadence === "monthly") {
    const monthDay = schedule.monthDay;
    if (
      typeof monthDay !== "number" ||
      monthDay < 1 ||
      monthDay > 28
    ) {
      return false;
    }
    return dayOfMonthFromIso(todayIso) === monthDay;
  }

  if (schedule.cadence === "quarterly" || schedule.cadence === "yearly") {
    return isScheduleDate(schedule, todayIso);
  }

  return false;
}

/**
 * Skip spawning an item when it already has an open issue from this list
 * (missed chores must not pile up), or when this occurrence was already
 * materialized (cron / manual retry safety).
 */
export function shouldSkipSpawnItem(
  itemId: string,
  openItemIds: ReadonlySet<string>,
  spawnedForOccurrence: ReadonlySet<string>,
): boolean {
  return openItemIds.has(itemId) || spawnedForOccurrence.has(itemId);
}

export function formatScheduleSummary(schedule: ListSchedule): string {
  if (schedule.cadence === null) {
    return "Manual";
  }

  if (schedule.cadence === "daily") {
    return "Every day";
  }

  if (schedule.cadence === "weekly") {
    const names = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const name =
      typeof schedule.weekday === "number" &&
      schedule.weekday >= 0 &&
      schedule.weekday <= 6
        ? names[schedule.weekday]
        : null;
    return name ? `Every ${name}` : "Weekly";
  }

  if (schedule.cadence === "monthly") {
    const day = schedule.monthDay;
    if (typeof day !== "number" || day < 1) {
      return "Monthly";
    }
    return `Monthly on the ${ordinal(day)}`;
  }

  if (schedule.cadence === "quarterly") {
    const day = schedule.monthDay;
    const month = scheduleMonth(schedule);
    if (typeof day !== "number" || day < 1 || month === null) {
      return "Every 3 months";
    }
    return `Every 3 months on the ${ordinal(day)}, starting in ${MONTH_NAMES[month - 1]}`;
  }

  if (schedule.cadence === "yearly") {
    const day = schedule.monthDay;
    const month = scheduleMonth(schedule);
    if (typeof day !== "number" || day < 1 || month === null) {
      return "Yearly";
    }
    return `Yearly on ${MONTH_NAMES[month - 1]} ${day}`;
  }

  return "Manual";
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function ordinal(day: number): string {
  const suffix =
    day % 10 === 1 && day !== 11
      ? "st"
      : day % 10 === 2 && day !== 12
        ? "nd"
        : day % 10 === 3 && day !== 13
          ? "rd"
          : "th";
  return `${day}${suffix}`;
}

function scheduleMonth(schedule: ListSchedule): number | null {
  const month = schedule.month ?? null;
  if (
    typeof month !== "number" ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return null;
  }
  return month;
}

function monthDayOf(schedule: ListSchedule): number | null {
  const day = schedule.monthDay;
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 28) {
    return null;
  }
  return day;
}

export function clampLeadDays(leadDays: number): number {
  if (!Number.isInteger(leadDays) || leadDays <= 0) return 0;
  return Math.min(leadDays, 366);
}

function parseIso(isoDate: string): { y: number; m: number; d: number } {
  if (!ISO_DATE.test(isoDate)) {
    throw new Error(`Expected YYYY-MM-DD, got ${isoDate}.`);
  }
  return {
    y: Number(isoDate.slice(0, 4)),
    m: Number(isoDate.slice(5, 7)),
    d: Number(isoDate.slice(8, 10)),
  };
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Add calendar days to a YYYY-MM-DD date. Month lengths stay in UTC. */
export function addCalendarDays(isoDate: string, days: number): string {
  const { y, m, d } = parseIso(isoDate);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return isoFromParts(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  );
}

function weekdayOfIso(isoDate: string): number {
  const { y, m, d } = parseIso(isoDate);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function quarterlyMonths(anchor: number): readonly number[] {
  const months: number[] = [];
  for (let step = 0; step < 4; step += 1) {
    months.push(((anchor - 1 + step * 3) % 12) + 1);
  }
  return months.sort((left, right) => left - right);
}

function scheduleIsConfigured(schedule: ListSchedule): boolean {
  if (schedule.cadence === "daily") return true;
  if (schedule.cadence === "weekly") {
    return (
      typeof schedule.weekday === "number" &&
      Number.isInteger(schedule.weekday) &&
      schedule.weekday >= 0 &&
      schedule.weekday <= 6
    );
  }
  if (schedule.cadence === "monthly") return monthDayOf(schedule) !== null;
  if (schedule.cadence === "quarterly" || schedule.cadence === "yearly") {
    return monthDayOf(schedule) !== null && scheduleMonth(schedule) !== null;
  }
  return false;
}

function isScheduleDate(schedule: ListSchedule, isoDate: string): boolean {
  if (!scheduleIsConfigured(schedule)) return false;
  const { m, d } = parseIso(isoDate);
  if (schedule.cadence === "daily") return true;
  if (schedule.cadence === "weekly") return weekdayOfIso(isoDate) === schedule.weekday;
  if (schedule.cadence === "monthly") return d === schedule.monthDay;
  if (schedule.cadence === "yearly") {
    return m === scheduleMonth(schedule) && d === schedule.monthDay;
  }
  if (schedule.cadence === "quarterly") {
    const month = scheduleMonth(schedule);
    return (
      month !== null &&
      quarterlyMonths(month).includes(m) &&
      d === schedule.monthDay
    );
  }
  return false;
}

function latestScheduleDateOnOrBefore(
  schedule: ListSchedule,
  horizon: string,
): string | null {
  if (!scheduleIsConfigured(schedule) || schedule.cadence === null) return null;
  if (schedule.cadence === "daily") return horizon;
  if (schedule.cadence === "weekly") {
    const delta = (weekdayOfIso(horizon) - (schedule.weekday as number) + 7) % 7;
    return addCalendarDays(horizon, -delta);
  }
  if (schedule.cadence === "monthly") {
    const { y, m, d } = parseIso(horizon);
    const day = schedule.monthDay as number;
    if (d >= day) return isoFromParts(y, m, day);
    const previous = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
    return isoFromParts(previous.y, previous.m, day);
  }
  const day = schedule.monthDay as number;
  const months =
    schedule.cadence === "yearly"
      ? [scheduleMonth(schedule) as number]
      : quarterlyMonths(scheduleMonth(schedule) as number);
  const { y } = parseIso(horizon);
  for (let year = y; year >= y - 1; year -= 1) {
    const candidates = months
      .map((month) => isoFromParts(year, month, day))
      .filter((iso) => iso <= horizon);
    if (candidates.length > 0) {
      return candidates.sort().at(-1) ?? null;
    }
  }
  return null;
}

/** Earliest schedule date on or after `onOrAfter`. */
export function nextOccurrenceOnOrAfter(
  schedule: ListSchedule,
  onOrAfter: string,
): string | null {
  if (!scheduleIsConfigured(schedule) || schedule.cadence === null) return null;
  if (schedule.cadence === "daily") return onOrAfter;
  if (schedule.cadence === "weekly") {
    const delta = ((schedule.weekday as number) - weekdayOfIso(onOrAfter) + 7) % 7;
    return addCalendarDays(onOrAfter, delta);
  }
  if (schedule.cadence === "monthly") {
    const { y, m, d } = parseIso(onOrAfter);
    const day = schedule.monthDay as number;
    if (d <= day) return isoFromParts(y, m, day);
    const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
    return isoFromParts(next.y, next.m, day);
  }
  const day = schedule.monthDay as number;
  const months =
    schedule.cadence === "yearly"
      ? [scheduleMonth(schedule) as number]
      : quarterlyMonths(scheduleMonth(schedule) as number);
  const { y } = parseIso(onOrAfter);
  for (let year = y; year <= y + 1; year += 1) {
    for (const month of months) {
      const iso = isoFromParts(year, month, day);
      if (iso >= onOrAfter) return iso;
    }
  }
  return null;
}

/**
 * Due date whose lead window includes today.
 * Dates before `notBeforeIso` (the day the routine was created) are not
 * backfilled. Returns null when the next real due date has not opened yet.
 */
export function occurrenceDueDate(
  schedule: ListSchedule,
  todayIso: string,
  leadDays = 0,
  notBeforeIso?: string | null,
): string | null {
  if (schedule.cadence === null || !scheduleIsConfigured(schedule)) return null;
  const horizon = addCalendarDays(todayIso, clampLeadDays(leadDays));
  const latest = latestScheduleDateOnOrBefore(schedule, horizon);
  if (!latest) return null;
  if (!notBeforeIso || latest >= notBeforeIso) return latest;
  const next = nextOccurrenceOnOrAfter(schedule, notBeforeIso);
  if (!next || next > horizon) return null;
  return next;
}

/** Schedule label plus how many days ahead the task shows up. */
export function formatRoutineSchedule(
  schedule: ListSchedule,
  leadDays = 0,
): string {
  const base = formatScheduleSummary(schedule);
  const lead = clampLeadDays(leadDays);
  if (lead <= 0) return base;
  return `${base}, ${lead} day${lead === 1 ? "" : "s"} ahead`;
}
