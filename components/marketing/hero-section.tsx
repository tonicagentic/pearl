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
            <h1 className={marketingType.display} style={{ perspective: 1200 }}>
              <span className="inline-block opacity-0">
                An AI assistant for self-employed professionals.
              </span>
            </h1>
            <p
              className={`mt-4 max-w-xl opacity-0 sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            >
              Independence splits work and life across too many plates. Too much
              stays in your head, or scattered across tools that add more to
              track.
            </p>
            <p
              className={`mt-3 max-w-xl opacity-0 sm:max-w-2xl ${marketingType.caption}`}
            >
              Built by someone who’s self-employed, for people with the same
              kind of independence.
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
          <h1 className={marketingType.display} style={{ perspective: 1200 }}>
            <HeroWords>An AI assistant for self-employed professionals.</HeroWords>
          </h1>

          <motion.p
            animate={blurVisible}
            className={`mt-4 max-w-xl sm:mt-5 sm:max-w-2xl ${marketingType.body}`}
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion ? { duration: 0 } : { duration: 1.1, ease: EASE }
            }
          >
            Independence splits work and life across too many plates. Too much
            stays in your head, or scattered across tools that add more to
            track.
          </motion.p>

          <motion.p
            animate={blurVisible}
            className={`mt-3 max-w-xl sm:max-w-2xl ${marketingType.caption}`}
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 1, ease: EASE, delay: 0.35 }
            }
          >
            Built by someone who’s self-employed, for people with the same kind
            of independence.
          </motion.p>

          <motion.div
            animate={blurVisible}
            className="mt-6 flex items-center justify-center gap-2 sm:mt-7 md:gap-3"
            initial={reduceMotion ? false : blurHidden}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 1, ease: EASE, delay: 0.65 }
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
