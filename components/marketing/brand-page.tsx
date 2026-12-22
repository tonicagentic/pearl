"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { PearlLockup } from "@/components/brand/pearl-lockup";
import { Logotype } from "@/components/brand/logotype";
import { PearlIcon } from "@/components/icons";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { MarketingSection } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { Button } from "@/components/ui/button";
import { PEARL_BRAND_DOWNLOADS } from "@/lib/brand/pearl-brand-kit";
import type { AuthMode } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

function PreviewCard({
  title,
  children,
  className,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card p-6 sm:p-8",
        className,
      )}
    >
      <p className="text-xs font-medium tracking-wide text-muted-foreground">
        {title}
      </p>
      <div className="mt-5 flex min-h-[5rem] items-center justify-center">
        {children}
      </div>
    </div>
  );
}

export function BrandPage({
  authMode,
  githubStars,
}: {
  readonly authMode: AuthMode;
  readonly githubStars: number | null;
}) {
  return (
    <MarketingShell authMode={authMode} githubStars={githubStars}>
      <BrandPageContent />
    </MarketingShell>
  );
}

function BrandPageContent() {
  return (
    <MarketingSection className="pt-28 sm:pt-32">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-medium text-muted-foreground">
          Brand guidelines
        </p>
        <h1 className={`mt-3 ${marketingType.sectionTitle}`}>Pearl</h1>
        <p className={`mt-4 ${marketingType.body}`}>
          Pearl is the AI assistant for people who work for themselves, built
          by Tonic Agentic. The identity pairs an organic pearl symbol with a
          custom PEARL wordmark—the final <span className="text-foreground">L</span>{" "}
          is lifted for a quiet signature.
        </p>

        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          <PreviewCard title="Symbol">
            <PearlIcon className="size-14 text-foreground" />
          </PreviewCard>
          <PreviewCard title="Wordmark">
            <Logotype className="h-6 w-full max-w-[9rem] text-foreground" product="pearl" />
          </PreviewCard>
          <PreviewCard className="sm:col-span-1" title="Lockup">
            <PearlLockup className="h-7 w-full max-w-[11rem]" />
          </PreviewCard>
        </div>

        <section className="mt-14 space-y-4">
          <h2 className="text-xl font-medium tracking-tight">Using the mark</h2>
          <ul className={`list-disc space-y-2 pl-5 ${marketingType.body}`}>
            <li>
              Use the <strong className="font-medium text-foreground">lockup</strong>{" "}
              in marketing, decks, and press when space allows.
            </li>
            <li>
              Use the <strong className="font-medium text-foreground">symbol</strong>{" "}
              alone for app icons, favicons, and avatars.
            </li>
            <li>
              Use the <strong className="font-medium text-foreground">wordmark</strong>{" "}
              when the symbol already appears nearby (for example, in the nav
              after scroll).
            </li>
            <li>
              Keep clear space around the mark; do not stretch, rotate, or add
              effects to the paths.
            </li>
            <li>
              On the web, prefer{" "}
              <Link className="text-foreground underline-offset-4 hover:underline" href="/pearl-mark.svg">
                pearl-mark.svg
              </Link>{" "}
              with <code className="text-sm">currentColor</code> so light and dark
              themes stay correct.
            </li>
          </ul>
        </section>

        <section className="mt-14 space-y-4">
          <h2 className="text-xl font-medium tracking-tight">Downloads</h2>
          <p className={marketingType.body}>
            Source SVGs come from the design system in{" "}
            <code className="text-sm">brand/pearl/</code>. Raster exports match
            what ships on the site and in the iOS app.
          </p>
          <ul className="mt-6 divide-y divide-border rounded-2xl border border-border">
            {PEARL_BRAND_DOWNLOADS.map((item) => (
              <li
                className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                key={item.id}
              >
                <div className="min-w-0">
                  <p className="text-base font-medium tracking-tight text-foreground">
                    {item.title}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {item.format}
                    </span>
                  </p>
                  <p className={`mt-1 ${marketingType.caption}`}>
                    {item.description}
                  </p>
                </div>
                <Button
                  asChild
                  className="shrink-0 rounded-full"
                  size="sm"
                  variant="outline"
                >
                  <a download={item.filename} href={item.href}>
                    Download
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </section>

        <p className={`mt-10 ${marketingType.caption}`}>
          Questions about co-branding or press use?{" "}
          <a
            className="text-foreground underline-offset-4 hover:underline"
            href="mailto:alex@tonicagentic.com"
          >
            alex@tonicagentic.com
          </a>
          .
        </p>
      </div>
    </MarketingSection>
  );
}