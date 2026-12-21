"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { HeroPhoneShowcase } from "@/components/marketing/hero-phone-showcase";
import { EASE, HeroWords } from "@/components/marketing/hero-word";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { usePrefersReducedMotion } from "@/components/marketing/use-prefers-reduced-motion";
import { MarketingHeroCta } from "@/components/marketing/marketing-hero-cta";
import { LATEST_CHANGELOG_ITEM } from "@/lib/changelog";

const HERO_HEADLINE = "AI for your life’s work";
const HERO_CATEGORY =
  "Pearl is the AI assistant for people who work for themselves.";
const HERO_PROMISE =
  "See who needs a follow-up, get a heads-up when a client confirms a booking, and know when your next estimated tax payment is due.";

const blurHidden = {
  opacity: 0,
  filter: "blur(12px)",
  y: -10,
};

const blurVisible = {
  opacity: 1,
  filter: "blur(0px)",
  y: 0,
};

export function HeroSection({
  onGetStarted,
}: {
  readonly onGetStarted: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    setMounted(true);
  }, []);

  const subcopy = (
    <p className={`mt-4 max-w-2xl sm:mt-5 ${marketingType.body}`}>
      <span className="font-medium text-foreground">{HERO_CATEGORY}</span>{" "}
      {HERO_PROMISE}
    </p>
  );

  const actions = <MarketingHeroCta onGetStarted={onGetStarted} />;

  // Plain markup until mount so SSR HTML matches the first client paint.
  if (!mounted) {
    return (
      <HeroStage
        copy={
          <div className="flex flex-col items-center">
            <p className="mb-4 opacity-0">
              <HeroChangelogBadge />
            </p>
            <h1 className={marketingType.display} style={{ perspective: 1200 }}>
              <span className="inline-block opacity-0">{HERO_HEADLINE}</span>
            </h1>
            <div className="opacity-0">{subcopy}</div>
            <div className="mt-6 opacity-0 sm:mt-7">{actions}</div>
          </div>
        }
        showcase={<HeroPhoneShowcase animate={false} />}
      />
    );
  }

  return (
    <HeroStage
      copy={
        <div className="flex flex-col items-center">
          <motion.p
            animate={blurVisible}
            className="mb-4"
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 0.8, ease: EASE }
            }
          >
            <HeroChangelogBadge />
          </motion.p>

          <h1 className={marketingType.display} style={{ perspective: 1200 }}>
            <HeroWords>{HERO_HEADLINE}</HeroWords>
          </h1>

          <motion.div
            animate={blurVisible}
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 1.1, ease: EASE }
            }
          >
            {subcopy}
          </motion.div>

          <motion.div
            animate={blurVisible}
            className="mt-6 sm:mt-7"
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 1, ease: EASE, delay: 0.45 }
            }
          >
            {actions}
          </motion.div>
        </div>
      }
      showcase={<HeroPhoneShowcase animate />}
    />
  );
}

function HeroStage({
  copy,
  showcase,
}: {
  readonly copy: ReactNode;
  readonly showcase: ReactNode;
}) {
  return (
    <section
      className="relative overflow-hidden pt-28 pb-8 sm:pt-32 sm:pb-12"
      id="hero"
    >
      <MarketingContainer className="relative">
        <div className="relative mx-auto flex flex-col">
          <div className="relative z-10 mx-auto w-full max-w-3xl text-center">
            {copy}
          </div>
          {showcase}
        </div>
      </MarketingContainer>
    </section>
  );
}

function HeroChangelogBadge() {
  return (
    <Link
      className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
      href={LATEST_CHANGELOG_ITEM.href}
    >
      <PearlIcon aria-hidden className="size-3.5 shrink-0 text-foreground" />
      <span>New: {LATEST_CHANGELOG_ITEM.title}</span>
      <span aria-hidden>→</span>
    </Link>
  );
}
