"use client";

import { ControlSection } from "@/components/marketing/control-section";
import { FaqSection } from "@/components/marketing/faq-section";
import { FinalCtaSection } from "@/components/marketing/final-cta-section";
import { HeroSection } from "@/components/marketing/hero-section";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { PricingSection } from "@/components/marketing/pricing-section";
import { ProductStorySection } from "@/components/marketing/product-story-section";
import type { AuthMode } from "@/lib/chat/types";

export function MarketingHomePage({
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
      githubStars={githubStars}
      home
      macosDownloadURL={macosDownloadURL}
    >
      {({ onGetStarted }) => (
        <>
          <HeroSection
            macosDownloadURL={macosDownloadURL}
            onGetStarted={onGetStarted}
          />
          <ProductStorySection />
          <ControlSection />
          <PricingSection onGetStarted={onGetStarted} />
          <FaqSection />
          <FinalCtaSection
            macosDownloadURL={macosDownloadURL}
            onGetStarted={onGetStarted}
          />
        </>
      )}
    </MarketingShell>
  );
}
