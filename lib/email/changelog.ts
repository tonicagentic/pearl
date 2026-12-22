export type ChangelogRelease = {
  readonly heading: string;
  readonly version: string;
  readonly date: string;
  readonly items: readonly string[];
};

const RELEASE_HEADING =
  /^##\s+(.+?)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/;

export function parseChangelogReleases(markdown: string): ChangelogRelease[] {
  const lines = markdown.split(/\r?\n/);
  const releases: ChangelogRelease[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const match = RELEASE_HEADING.exec(lines[index]?.trim() ?? "");
    if (!match) continue;

    const heading = match[1]?.trim() ?? "";
    const date = match[2] ?? "";
    const items: string[] = [];
    let current = "";
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor] ?? "";
      if (line.startsWith("## ")) break;
      if (/^-\s+/.test(line)) {
        if (current) items.push(current);
        current = line.replace(/^-\s+/, "").trim();
      } else if (current && /^\s{2,}\S/.test(line)) {
        current += ` ${line.trim()}`;
      }
    }
    if (current) items.push(current);

    releases.push({
      heading,
      version: heading.split(/\s+/)[0] ?? heading,
      date,
      items,
    });
  }
  return releases;
}

export function releasesAfter(
  releases: readonly ChangelogRelease[],
  lastIncludedRelease: string | null,
): ChangelogRelease[] {
  if (!lastIncludedRelease) return releases.slice(0, 1);
  const boundary = releases.findIndex(
    (release) => release.version === lastIncludedRelease,
  );
  return boundary < 0 ? releases.slice(0, 1) : releases.slice(0, boundary);
}

export function productUpdateItems(
  releases: readonly ChangelogRelease[],
  limit = 8,
): string[] {
  return releases
    .flatMap((release) => release.items)
    .filter((item) => item.length > 0)
    .slice(0, limit);
}
