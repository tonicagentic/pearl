"use client";

import { motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { HeroOrbitCards } from "@/components/marketing/hero-orbit";
import { EASE, HeroWords } from "@/components/marketing/hero-word";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { usePrefersReducedMotion } from "@/components/marketing/use-prefers-reduced-motion";
import { Button } from "@/components/ui/button";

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

  // Plain markup until mount so SSR HTML matches the first client paint.
  if (!mounted) {
    return (
      <HeroStage
        copy={
          <div className="flex flex-col items-center">
            <p className="mb-4 opacity-0">
              <HeroBetaBadge />
            </p>
            <h1 className={marketingType.display} style={{ perspective: 1200 }}>
              <span className="inline-block opacity-0">
                Keep work and life in one place.
              </span>
            </h1>
            <p
              className={`mt-4 max-w-xl opacity-0 sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            >
              Pearl is an AI assistant for self-employed professionals. It
              learns your world — chat, projects, finances, and the rest — so
              less stays stuck in your head or scattered across tools.
            </p>
            <div className="mt-6 flex items-center justify-center gap-2 opacity-0 sm:mt-7 md:gap-3">
              <HeroActions onGetStarted={onGetStarted} />
            </div>
          </div>
        }
        orbit={<HeroOrbitCards animate={false} reduceMotion />}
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
            <HeroBetaBadge />
          </motion.p>

          <h1 className={marketingType.display} style={{ perspective: 1200 }}>
            <HeroWords>Keep work and life in one place.</HeroWords>
          </h1>

          <motion.p
            animate={blurVisible}
            className={`mt-4 max-w-xl sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 1.1, ease: EASE }
            }
          >
            Pearl is an AI assistant for self-employed professionals. It learns
            your world — chat, projects, finances, and the rest — so less stays
            stuck in your head or scattered across tools.
          </motion.p>

          <motion.div
            animate={blurVisible}
            className="mt-6 flex items-center justify-center gap-2 sm:mt-7 md:gap-3"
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
      orbit={<HeroOrbitCards animate reduceMotion={reduceMotion} />}
    />
  );
}

function HeroStage({
  copy,
  orbit,
}: {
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

function HeroBetaBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
      Now in beta
    </span>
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
        See what it does
      </Button>
    </>
  );
}
