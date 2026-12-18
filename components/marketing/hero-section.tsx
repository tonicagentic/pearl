"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ChatCardOrbit } from "@/components/marketing/chat-card-orbit";
import { EASE, HeroWords } from "@/components/marketing/hero-word";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { usePrefersReducedMotion } from "@/components/marketing/use-prefers-reduced-motion";
import { Button } from "@/components/ui/button";
import { LATEST_CHANGELOG_ITEM } from "@/lib/changelog";

const HERO_HEADLINE = "Keep work moving without holding it all in your head.";
const HERO_CATEGORY =
  "Pearl is the AI assistant for self-employed professionals.";
const HERO_PROMISE =
  "It keeps track of what you decided, what’s still open, and what needs your attention, so you can pick up where you left off and hand Pearl the next step without starting over.";

const blurHidden = {
  opacity: 0,
  filter: "blur(12px)",
  y: -10 };

const blurVisible = {
  opacity: 1,
  filter: "blur(0px)",
  y: 0 };

export function HeroSection({
  onGetStarted }: {
  readonly onGetStarted: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    setMounted(true);
  }, []);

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
            <p
              className={`mt-4 max-w-xl opacity-0 sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            >
              <span className="block font-medium text-foreground">
                {HERO_CATEGORY}
              </span>
              <span className="mt-2 block">{HERO_PROMISE}</span>
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2 opacity-0 sm:mt-7 md:gap-3">
              <HeroActions onGetStarted={onGetStarted} />
            </div>
          </div>
        }
        orbit={<ChatCardOrbit animate={false} reduceMotion />}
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

          <motion.p
            animate={blurVisible}
            className={`mt-4 max-w-xl sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 1.1, ease: EASE }
            }
          >
            <span className="block font-medium text-foreground">
              {HERO_CATEGORY}
            </span>
            <span className="mt-2 block">{HERO_PROMISE}</span>
          </motion.p>

          <motion.div
            animate={blurVisible}
            className="mt-6 flex flex-wrap items-center justify-center gap-2 sm:mt-7 md:gap-3"
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 1, ease: EASE, delay: 0.45 }
            }
          >
            <HeroActions onGetStarted={onGetStarted} />
          </motion.div>
        </div>
      }
      orbit={<ChatCardOrbit animate reduceMotion={reduceMotion} />}
    />
  );
}

function HeroStage({
  copy,
  orbit }: {
  readonly copy: ReactNode;
  readonly orbit: ReactNode;
}) {
  return (
    <section
      className="relative overflow-hidden pt-28 pb-16 sm:pt-32 sm:pb-24"
      id="hero"
    >
      <MarketingContainer className="relative">
        <div className="relative mx-auto flex min-h-[min(78vh,820px)] flex-col justify-center md:min-h-[min(84vh,900px)]">
          <div className="relative z-10 mx-auto w-full max-w-3xl text-center">
            {copy}
          </div>
          {/* Desktop cards orbit absolutely; mobile cards flow under the CTAs */}
          {orbit}
        </div>
      </MarketingContainer>
    </section>
  );
}

function HeroChangelogBadge() {
  return (
    <Link
      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
      href={LATEST_CHANGELOG_ITEM.href}
    >
      <span>New: {LATEST_CHANGELOG_ITEM.title}</span>
      <span aria-hidden>→</span>
    </Link>
  );
}

function HeroActions({ onGetStarted }: { readonly onGetStarted: () => void }) {
  return (
    <>
      <Button
        className="h-9 rounded-full px-4 md:h-11 md:px-6 md:text-base"
        onClick={onGetStarted}
        type="button"
      >
        Get started
      </Button>
      <Button
        className="h-9 rounded-full px-4 md:h-11 md:px-6 md:text-base"
        onClick={() => {
          document
            .getElementById("capabilities")
            ?.scrollIntoView({ behavior: "smooth" });
        }}
        type="button"
        variant="secondary"
      >
        See what Pearl can do
      </Button>
    </>
  );
}
