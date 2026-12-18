export const LATEST_CHANGELOG_ITEM = {
  title: "Responsibilities and checklists",
  release: "0.1.12 (OTA 23)",
  date: "2026-12-15",
  href: "/changelog#0-1-12-ota-23-2026-12-15",
} as const;

export function changelogId(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export type ChangelogCategory = {
  readonly heading: string;
  readonly items: readonly string[];
};

export type ChangelogRelease = {
  readonly heading: string;
  readonly id: string;
  readonly categories: readonly ChangelogCategory[];
};
