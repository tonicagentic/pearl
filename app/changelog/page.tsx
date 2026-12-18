import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Suspense } from "react";
import { ChangelogPage } from "@/components/marketing/changelog-page";
import {
  changelogId,
  type ChangelogRelease,
} from "@/lib/changelog";
import { getGithubStars } from "@/lib/github-stars";
import { getInitialSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Changelog",
  description:
    "New capabilities, product changes, and fixes across Pearl on the web and iPhone.",
};

function loadReleases(): readonly ChangelogRelease[] {
  const raw = readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8");
  return raw
    .split(/\n(?=## )/)
    .slice(1)
    .map((block) => {
      const [headingLine, ...lines] = block.trim().split("\n");
      const heading = (headingLine ?? "").replace(/^##\s+/, "");
      const categories: { heading: string; items: string[] }[] = [];
      let current: { heading: string; items: string[] } | undefined;

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || /^\[[^\]]+\]:/.test(line)) continue;

        if (line.startsWith("### ")) {
          current = { heading: line.replace(/^###\s+/, ""), items: [] };
          categories.push(current);
          continue;
        }

        if (line.startsWith("- ")) {
          current?.items.push(line.replace(/^-\s+/, ""));
          continue;
        }

        if (current?.items.length) {
          const lastIndex = current.items.length - 1;
          current.items[lastIndex] = `${current.items[lastIndex]} ${line}`;
        }
      }

      return {
        heading,
        id: changelogId(heading),
        categories: categories.filter((category) => category.items.length > 0),
      };
    })
    .filter((release) => release.heading !== "Unreleased");
}

export default function Page() {
  return (
    <Suspense fallback={<ChangelogFallback />}>
      <ResolvedChangelog />
    </Suspense>
  );
}

async function ResolvedChangelog() {
  const setupStatus = getInitialSetupStatus();
  const githubStars = await getGithubStars();
  return (
    <ChangelogPage
      authMode={setupStatus.authMode}
      githubStars={githubStars}
      releases={loadReleases()}
    />
  );
}

function ChangelogFallback() {
  const setupStatus = getInitialSetupStatus();
  return (
    <ChangelogPage
      authMode={setupStatus.authMode}
      githubStars={null}
      releases={loadReleases()}
    />
  );
}
