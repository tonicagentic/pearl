import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const metadata: Metadata = {
  title: "Pearl changelog",
  description: "What changed in Pearl.",
};

type Section = {
  readonly heading: string;
  readonly body: readonly string[];
};

function loadSections(): readonly Section[] {
  const raw = readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8");
  return raw
    .split(/\n(?=## )/)
    .slice(1)
    .map((block) => {
      const [headingLine, ...rest] = block.trim().split("\n");
      return {
        heading: (headingLine ?? "").replace(/^##\s+/, ""),
        body: rest.filter((line) => line.trim().length > 0),
      };
    })
    .filter((section) => section.heading !== "Unreleased");
}

export default function ChangelogPage() {
  const sections = loadSections();
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 px-6 py-16">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Pearl by Tonic Agentic</p>
        <h1 className="text-3xl font-semibold tracking-tight">What's new</h1>
      </div>
      <div className="space-y-8 text-sm leading-6 text-muted-foreground">
        {sections.map((section) => (
          <section key={section.heading} className="space-y-3">
            <h2 className="text-base font-medium text-foreground">{section.heading}</h2>
            {section.body.map((line, index) => {
              const text = line.replace(/^- /, "").replace(/^### /, "");
              if (line.startsWith("### ")) {
                return (
                  <h3 key={`${section.heading}-${index}`} className="text-sm font-medium text-foreground">
                    {text}
                  </h3>
                );
              }
              return <p key={`${section.heading}-${index}`}>{text}</p>;
            })}
          </section>
        ))}
      </div>
    </main>
  );
}
