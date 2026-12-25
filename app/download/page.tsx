import type { Metadata } from "next";
import { Suspense } from "react";
import { DownloadPage } from "@/components/marketing/download-page";
import { getGithubStars } from "@/lib/github-stars";
import { getInitialSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Download",
  description:
    "Use Pearl, the AI assistant for self-employed professionals, on the web and on iPhone. The open-source project can also be self-hosted.",
};

function macosDownloadURL() {
  const raw = process.env.PEARL_MACOS_DOWNLOAD_URL?.trim();
  if (!raw) return undefined;
  const url = URL.parse(raw);
  if (url?.protocol !== "https:" || !url.hostname.endsWith(".public.blob.vercel-storage.com") ||
      url.username || url.password || url.port || url.search || url.hash ||
      !/\/Pearl-\d+\.\d+\.\d+-[1-9]\d*\.(dmg|zip)$/.test(url.pathname)) {
    return undefined;
  }
  return url.href;
}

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
    <DownloadPage authMode={setupStatus.authMode} githubStars={null} macosDownloadURL={macosDownloadURL()} />
  );
}
