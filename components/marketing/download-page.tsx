"use client";

import { GlobeIcon, MonitorIcon, SmartphoneIcon } from "lucide-react";
import { GITHUB_URL } from "@/components/marketing/constants";
import { MarketingSection } from "@/components/marketing/section";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { marketingType } from "@/components/marketing/type";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { AuthMode } from "@/lib/chat/types";
import { IOS_APP_STORE_URL } from "@/lib/marketing";

const ROWS = [
  {
    id: "web",
    title: "Web",
    body: "Chat, durable Jobs, projects, files, connections, specialists, and finances in the browser.",
    icon: GlobeIcon,
    cta: "Open",
  },
  {
    id: "ios",
    title: "iOS",
    body: "Start and revisit Jobs, approve actions, open files, and keep up with projects, routines, email, and finances from iPhone.",
    icon: SmartphoneIcon,
    cta: "App Store",
  },
] as const;

export function DownloadPage({
  authMode,
  githubStars,
  macosDownloadURL,
}: {
  readonly authMode: AuthMode;
  readonly githubStars: number | null;
  readonly macosDownloadURL?: string;
}) {
  return (
    <MarketingShell
      authMode={authMode}
      callbackPath="/download"
      githubStars={githubStars}
      macosDownloadURL={macosDownloadURL}
    >
      {({ onGetStarted }) => (
        <DownloadPageContent
          onGetStarted={onGetStarted}
          macosDownloadURL={macosDownloadURL}
        />
      )}
    </MarketingShell>
  );
}

function DownloadPageContent({
  onGetStarted,
  macosDownloadURL,
}: {
  readonly onGetStarted: () => void;
  readonly macosDownloadURL?: string;
}) {
  return (
    <MarketingSection className="pt-28 sm:pt-32">
      <div className="mx-auto max-w-2xl">
        <h1 className={marketingType.sectionTitle}>Download</h1>
        <p className={`mt-4 ${marketingType.body}`}>
          Pearl is the AI assistant for self-employed professionals—on the web
          {macosDownloadURL ? ", iPhone, and Mac." : " and on iPhone."}
        </p>

        <ul className="mt-12">
          {ROWS.map((row, index) => {
            const Icon = row.icon;
            return (
              <li key={row.id}>
                {index > 0 ? <Separator className="my-0" /> : null}
                <div className="flex items-center gap-4 py-6">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Icon aria-hidden className="size-4 text-foreground" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium tracking-tight text-foreground">
                      {row.title}
                    </p>
                    <p className={`mt-1 ${marketingType.caption}`}>
                      {row.body}
                    </p>
                  </div>
                  {row.id === "ios" ? (
                    <Button
                      asChild
                      className="shrink-0 rounded-full"
                      variant="outline"
                    >
                      <a href={IOS_APP_STORE_URL} rel="noreferrer">
                        {row.cta}
                      </a>
                    </Button>
                  ) : (
                    <Button
                      className="shrink-0 rounded-full"
                      onClick={onGetStarted}
                      type="button"
                      variant="outline"
                    >
                      {row.cta}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
          {macosDownloadURL ? (
            <li>
              <Separator className="my-0" />
              <div className="flex items-center gap-4 py-6">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
                  <MonitorIcon aria-hidden className="size-4 text-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-medium tracking-tight text-foreground">
                    macOS (alpha)
                  </p>
                  <p className={`mt-1 ${marketingType.caption}`}>
                    Native Pearl for macOS 26 or later, with automatic updates.
                    Sign in with your Pearl account.
                  </p>
                </div>
                <Button
                  asChild
                  className="shrink-0 rounded-full"
                  variant="outline"
                >
                  <a
                    href={macosDownloadURL}
                    aria-label="Download Pearl for macOS"
                  >
                    Download
                  </a>
                </Button>
              </div>
            </li>
          ) : null}
        </ul>

        <p className={`mt-8 ${marketingType.caption}`}>
          Prefer to run Pearl on your own infrastructure?{" "}
          <a
            className="underline underline-offset-4 transition-colors hover:text-foreground"
            href={GITHUB_URL}
            rel="noreferrer"
            target="_blank"
          >
            Self-host from GitHub
          </a>
          .
        </p>
      </div>
    </MarketingSection>
  );
}
