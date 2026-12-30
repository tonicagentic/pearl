import type { Metadata } from "next";
import { Suspense } from "react";
import { DownloadPage } from "@/components/marketing/download-page";
import { getGithubStars } from "@/lib/github-stars";
import { macosDownloadURL } from "@/lib/macos-download";
import { getInitialSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Download",
  description:
    "Download Pearl for iPhone from the App Store, get the Mac app, or use Pearl on the web. The open-source project can also be self-hosted.",
};

export default function Page() {
  return (
    <Suspense fallback={<DownloadFallback />}>
      <ResolvedDownload />
    </Suspense>
  );
}

async function ResolvedDownload() {
  const setupStatus = getInitialSetupStatus();
  const githubStars = await getGithubStars();

  return (
    <DownloadPage
      authMode={setupStatus.authMode}
      githubStars={githubStars}
      macosDownloadURL={macosDownloadURL()}
    />
  );
}

function DownloadFallback() {
  const setupStatus = getInitialSetupStatus();
  return (
    <DownloadPage
      authMode={setupStatus.authMode}
      githubStars={null}
      macosDownloadURL={macosDownloadURL()}
    />
  );
}
