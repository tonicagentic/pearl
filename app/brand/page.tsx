import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandPage } from "@/components/marketing/brand-page";
import { getGithubStars } from "@/lib/github-stars";
import { getInitialSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Brand",
  description:
    "Pearl brand guidelines, logo downloads, and usage notes for the symbol, wordmark, and lockup.",
};

export default function Page() {
  return (
    <Suspense fallback={<BrandFallback />}>
      <ResolvedBrand />
    </Suspense>
  );
}

async function ResolvedBrand() {
  const setupStatus = getInitialSetupStatus();
  const githubStars = await getGithubStars();

  return (
    <BrandPage authMode={setupStatus.authMode} githubStars={githubStars} />
  );
}

function BrandFallback() {
  const setupStatus = getInitialSetupStatus();
  return <BrandPage authMode={setupStatus.authMode} githubStars={null} />;
}