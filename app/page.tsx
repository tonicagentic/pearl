import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatAppShell } from "@/app/_components/chat-app-shell";
import { HomeChatPage } from "@/app/_components/home-chat-page";
import { MarketingHomePage } from "@/components/marketing/marketing-home-page";
import { getGithubStars } from "@/lib/github-stars";
import { macosDownloadURL } from "@/lib/macos-download";
import { getServerViewer } from "@/lib/session";
import { getInitialSetupStatus } from "@/lib/setup";

const HOME_TITLE = "AI for your life’s work";
const HOME_DESCRIPTION =
  "Pearl is the AI assistant for people who work for themselves. See who needs a follow-up, get a heads-up when a client confirms a booking, and know when your next estimated tax payment is due.";

export const metadata: Metadata = {
  title: {
    absolute: `${HOME_TITLE} · Pearl`,
  },
  description: HOME_DESCRIPTION,
};

type HomeSearchParams = Promise<{
  readonly home?: string | string[];
}>;

/**
 * Static shell: session/headers stay inside Suspense so `/` can prerender under
 * cacheComponents. Branching uses the sync initial setup status (no DB round
 * trip); ChatAppShell's bootstrap still resolves the real setup status.
 */
export default function Page({
  searchParams,
}: {
  readonly searchParams: HomeSearchParams;
}) {
  return (
    <Suspense fallback={<HomeFallback />}>
      <ResolvedHome searchParams={searchParams} />
    </Suspense>
  );
}

async function ResolvedHome({
  searchParams,
}: {
  readonly searchParams: HomeSearchParams;
}) {
  const setupStatus = getInitialSetupStatus();
  const params = await searchParams;
  const forceHome =
    process.env.NODE_ENV === "development" && paramIsOne(params.home);

  const githubStars = await getGithubStars();

  if (forceHome) {
    return (
      <MarketingHomePage
        authMode={setupStatus.authMode}
        githubStars={githubStars}
        macosDownloadURL={macosDownloadURL()}
      />
    );
  }

  const viewer = await getServerViewer(setupStatus);

  if (setupStatus.appReady && !viewer) {
    return (
      <MarketingHomePage
        authMode={setupStatus.authMode}
        githubStars={githubStars}
        macosDownloadURL={macosDownloadURL()}
      />
    );
  }

  return (
    <ChatAppShell>
      <HomeChatPage />
    </ChatAppShell>
  );
}

function HomeFallback() {
  const setupStatus = getInitialSetupStatus();
  // Logged-in / app-ready sessions should not flash marketing chrome while
  // viewer resolution suspends.
  if (setupStatus.appReady) {
    return <ChatShellSkeleton />;
  }
  return (
    <MarketingHomePage
      authMode={setupStatus.authMode}
      githubStars={null}
      macosDownloadURL={macosDownloadURL()}
    />
  );
}

function ChatShellSkeleton() {
  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <div className="hidden w-64 shrink-0 border-r border-border bg-background md:block" />
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="bg-background flex min-h-0 flex-1 flex-col" />
      </div>
    </div>
  );
}

function paramIsOne(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value.includes("1");
  }
  return value === "1";
}
