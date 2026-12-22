/** Pure date helpers for bill cadence advancement (safe for unit tests). */

export function advanceBillNextDate(from: Date, cadence: string): Date {
  const next = new Date(from);
  if (cadence === "one_time") return next;
  if (cadence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }
  const months = cadence === "annual" ? 12 : cadence === "semi_annual" ? 6 : cadence === "quarterly" ? 3 : 1;
  next.setUTCMonth(next.getUTCMonth() + months + 1, 0);
  next.setUTCDate(Math.min(from.getUTCDate(), next.getUTCDate()));
  return next;
}

export function billDateLabel(date: Date) {
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
  });
}
