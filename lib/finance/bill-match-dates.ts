/** Pure date helpers for bill cadence advancement (safe for unit tests). */

export function advanceBillNextDate(from: Date, cadence: string): Date {
  const next = new Date(from);
  switch (cadence) {
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    case "semi_annual":
      next.setMonth(next.getMonth() + 6);
      break;
    case "annual":
      next.setFullYear(next.getFullYear() + 1);
      break;
    case "one_time":
      break;
    case "monthly":
    default:
      next.setMonth(next.getMonth() + 1);
      break;
  }
  return next;
}
