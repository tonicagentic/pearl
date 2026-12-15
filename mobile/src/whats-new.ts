/** Bundled announcement. Bump `id` with `extra.pearlOta` when the card should show again. */
export const WHATS_NEW = {
  id: "23",
  title: "Responsibilities",
  body: "You can keep areas like apartment, self-care, and taxes in one place, with checklists and the last time you handled each one.",
  changelogUrl: "https://pearl.diy/changelog",
  buttonLabel: "See what's new",
} as const;

/** True until this device has dismissed the bundled announcement. */
export function shouldShowWhatsNew(
  seenId: string | null | undefined,
  announcementId: string = WHATS_NEW.id,
): boolean {
  if (!announcementId) return false;
  return (seenId?.trim() ?? "") !== announcementId;
}
