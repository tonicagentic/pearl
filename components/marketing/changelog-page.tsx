"use client";

import { MarketingShell } from "@/components/marketing/marketing-shell";
import { MarketingContainer } from "@/components/marketing/section";
import type { AuthMode } from "@/lib/chat/types";
import type { ChangelogRelease } from "@/lib/changelog";

export function ChangelogPage({
  authMode,
  githubStars,
  releases,
}: {
  readonly authMode: AuthMode;
  readonly githubStars: number | null;
  readonly releases: readonly ChangelogRelease[];
}) {
  return (
    <MarketingShell
      authMode={authMode}
      callbackPath="/changelog"
      githubStars={githubStars}
    >
      <MarketingContainer className="pt-32 pb-24 sm:pt-40 sm:pb-32">
        <div className="mx-auto max-w-3xl">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-muted-foreground">
              Changelog
            </p>
            <h1 className="mt-3 text-4xl font-medium tracking-tight sm:text-6xl">
              What’s new in Pearl
            </h1>
            <p className="mt-5 text-lg leading-8 text-muted-foreground">
              New capabilities, product changes, and fixes across Pearl on the
              web and iPhone.
            </p>
          </div>

          <div className="mt-16 divide-y divide-border border-y border-border sm:mt-24">
            {releases.map((release, releaseIndex) => (
              <article
                className="grid gap-8 py-12 sm:grid-cols-[12rem_1fr] sm:py-16"
                id={release.id}
                key={release.heading}
              >
                <div>
                  <h2 className="text-base font-medium text-foreground">
                    {release.heading}
                  </h2>
                  {releaseIndex === 0 ? (
                    <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Latest
                    </p>
                  ) : null}
                </div>

                <div className="space-y-8">
                  {release.categories.map((category) => (
                    <section key={category.heading}>
                      <h3 className="text-sm font-medium text-foreground">
                        {category.heading}
                      </h3>
                      <ul className="mt-3 space-y-3">
                        {category.items.map((item) => (
                          <li
                            className="text-sm leading-6 text-muted-foreground"
                            key={item}
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </MarketingContainer>
    </MarketingShell>
  );
}
