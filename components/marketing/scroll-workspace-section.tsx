"use client";

import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import { useRef, useState } from "react";
import { PearlIcon } from "@/components/icons";
import {
  CAPABILITY_STORIES,
  type CapabilityStory,
} from "@/components/marketing/capability-stories";
import {
  getMarketingChatCard,
  type MarketingChatCardId,
} from "@/components/marketing/marketing-chat-cards";
import { MarketingJsonCard } from "@/components/marketing/marketing-json-card";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { cn } from "@/lib/utils";

type SceneCard = {
  readonly id: MarketingChatCardId;
  readonly left: string;
  readonly top: string;
  readonly scale: number;
  readonly opacity: number;
  readonly startX: number;
  readonly startY: number;
  readonly deckLeft: string;
  readonly deckTop: string;
};

const SCENE_CARDS: readonly SceneCard[] = [
  {
    id: "deployment",
    left: "2%",
    top: "23%",
    scale: 0.66,
    opacity: 0.5,
    startX: -420,
    startY: -120,
    deckLeft: "57%",
    deckTop: "24%",
  },
  {
    id: "research",
    left: "18%",
    top: "9%",
    scale: 0.58,
    opacity: 0.42,
    startX: -260,
    startY: -360,
    deckLeft: "68%",
    deckTop: "24%",
  },
  {
    id: "schedule",
    left: "42%",
    top: "4%",
    scale: 0.52,
    opacity: 0.34,
    startX: 0,
    startY: -420,
    deckLeft: "79%",
    deckTop: "24%",
  },
  {
    id: "mail",
    left: "69%",
    top: "10%",
    scale: 0.62,
    opacity: 0.46,
    startX: 300,
    startY: -340,
    deckLeft: "57%",
    deckTop: "40%",
  },
  {
    id: "memory",
    left: "82%",
    top: "28%",
    scale: 0.7,
    opacity: 0.62,
    startX: 440,
    startY: -80,
    deckLeft: "68%",
    deckTop: "40%",
  },
  {
    id: "workspace",
    left: "80%",
    top: "58%",
    scale: 0.82,
    opacity: 0.84,
    startX: 460,
    startY: 180,
    deckLeft: "79%",
    deckTop: "40%",
  },
  {
    id: "finances",
    left: "62%",
    top: "74%",
    scale: 0.92,
    opacity: 1,
    startX: 220,
    startY: 380,
    deckLeft: "57%",
    deckTop: "56%",
  },
  {
    id: "build",
    left: "34%",
    top: "78%",
    scale: 0.88,
    opacity: 0.96,
    startX: -80,
    startY: 420,
    deckLeft: "68%",
    deckTop: "56%",
  },
  {
    id: "job",
    left: "6%",
    top: "61%",
    scale: 0.8,
    opacity: 0.82,
    startX: -440,
    startY: 220,
    deckLeft: "79%",
    deckTop: "56%",
  },
];

const MOBILE_CARD_IDS: readonly MarketingChatCardId[] = [
  "memory",
  "mail",
  "job",
  "finances",
];

function ScrollSceneCard({
  card,
  index,
  progress,
  reduceMotion,
}: {
  readonly card: SceneCard;
  readonly index: number;
  readonly progress: MotionValue<number>;
  readonly reduceMotion: boolean;
}) {
  const cardDef = getMarketingChatCard(card.id);
  const enterStart = 0.06 + index * 0.004;
  const enterEnd = 0.135 + index * 0.003;
  const x = useTransform(
    progress,
    [0, enterStart, enterEnd],
    [card.startX, card.startX, 0],
  );
  const y = useTransform(
    progress,
    [0, enterStart, enterEnd],
    [card.startY, card.startY, 0],
  );
  const opacity = useTransform(
    progress,
    [0, enterStart, enterStart + 0.025, 0.225, 0.265],
    [0, 0, card.opacity, 1, 0],
  );
  const scale = useTransform(
    progress,
    [0, enterStart, enterEnd, 0.225],
    [card.scale * 0.5, card.scale * 0.5, card.scale, 0.36],
  );
  const left = useTransform(
    progress,
    [0, 0.16, 0.225],
    [card.left, card.left, card.deckLeft],
  );
  const top = useTransform(
    progress,
    [0, 0.16, 0.225],
    [card.top, card.top, card.deckTop],
  );

  return (
    <motion.div
      className="absolute origin-top-left"
      style={{
        left,
        opacity: reduceMotion ? card.opacity : opacity,
        scale: reduceMotion ? card.scale : scale,
        top,
        width: cardDef.width,
        x: reduceMotion ? 0 : x,
        y: reduceMotion ? 0 : y,
      }}
    >
      <MarketingJsonCard spec={cardDef.spec} />
    </motion.div>
  );
}

const CAPABILITY_START = 0.255;

function useActiveCapability(
  progress: MotionValue<number>,
  start: number = CAPABILITY_START,
) {
  const [activeIndex, setActiveIndex] = useState(0);

  useMotionValueEvent(progress, "change", (value) => {
    const phase =
      ((value - start) / (1 - start)) * CAPABILITY_STORIES.length;
    const nextIndex = Math.max(
      0,
      Math.min(CAPABILITY_STORIES.length - 1, Math.floor(phase)),
    );
    setActiveIndex((current) => (current === nextIndex ? current : nextIndex));
  });

  return activeIndex;
}

function CapabilityPanel({
  activeIndex,
  className,
}: {
  readonly activeIndex: number;
  readonly className?: string;
}) {
  const story = CAPABILITY_STORIES[activeIndex]!;
  const Visual = story.visual;

  return (
    <div
      aria-hidden
      className={cn(
        "grid min-h-0 items-center gap-6 md:grid-cols-2 md:gap-14",
        className,
      )}
    >
      <div className="relative min-h-[250px] md:min-h-[410px]">
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="absolute inset-0 flex flex-col justify-center"
            exit={{ opacity: 0, y: -18 }}
            initial={{ opacity: 0, y: 18 }}
            key={story.id}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {String(activeIndex + 1).padStart(2, "0")} /{" "}
              {String(CAPABILITY_STORIES.length).padStart(2, "0")}
            </p>
            <h3 className="mt-3 text-3xl font-medium tracking-tight md:text-5xl">
              {story.title}
            </h3>
            <p className="mt-4 text-sm leading-6 text-muted-foreground md:text-base md:leading-7">
              {story.body}
            </p>
            <p className="mt-4 hidden text-sm leading-6 text-muted-foreground md:block">
              {story.detail}
            </p>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="relative min-h-[280px] md:min-h-[440px]">
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="absolute inset-0 flex items-center"
            exit={{ opacity: 0, y: -18 }}
            initial={{ opacity: 0, y: 18 }}
            key={story.id}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="w-[138.889%] origin-top-left [zoom:.72] md:w-full md:[zoom:1]">
              <Visual />
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div
        aria-hidden
        className="col-span-full flex items-center justify-center gap-1.5"
      >
        {CAPABILITY_STORIES.map((item, index) => (
          <span
            className={cn(
              "h-1 rounded-full transition-[width,background-color] duration-300",
              index === activeIndex
                ? "w-8 bg-foreground"
                : "w-3 bg-muted-foreground/30",
            )}
            key={item.id}
          />
        ))}
      </div>
    </div>
  );
}

function StaticCapabilityList() {
  return (
    <div className="hidden py-20 motion-reduce:block">
      <MarketingContainer className="flex flex-col gap-20">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className={marketingType.sectionTitle}>
            The context stays. The work keeps moving.
          </h2>
          <p className={`mt-4 ${marketingType.body}`}>
            Pearl remembers the decisions, keeps the open loops together, and
            can take the next step—whether you are at your desk or out in the
            world.
          </p>
        </div>

        {CAPABILITY_STORIES.map((story, index) => {
          const Visual = story.visual;
          return (
            <article
              className="grid items-center gap-8 md:grid-cols-2 md:gap-14"
              key={story.id}
            >
              <div className={cn(index % 2 === 1 && "md:order-2")}>
                <h3 className={marketingType.sectionTitle}>{story.title}</h3>
                <p className={`mt-4 ${marketingType.body}`}>{story.body}</p>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">
                  {story.detail}
                </p>
              </div>
              <div className={cn(index % 2 === 1 && "md:order-1")}>
                <Visual />
              </div>
            </article>
          );
        })}
      </MarketingContainer>
    </div>
  );
}

function ScreenReaderCapabilityList() {
  return (
    <div className="sr-only motion-reduce:hidden">
      <h2>Pearl capabilities</h2>
      {CAPABILITY_STORIES.map((story) => (
        <article key={story.id}>
          <h3>{story.title}</h3>
          <p>{story.body}</p>
          <p>{story.detail}</p>
        </article>
      ))}
    </div>
  );
}

function DesktopScrollScene() {
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });
  const progress = useSpring(scrollYProgress, {
    damping: 34,
    mass: 0.18,
    stiffness: 150,
  });
  const activeIndex = useActiveCapability(scrollYProgress);
  const introOpacity = useTransform(
    progress,
    [0, 0.025, 0.06],
    [1, 1, 0],
  );
  const introY = useTransform(progress, [0.025, 0.06], [0, -28]);
  const markOpacity = useTransform(
    progress,
    [0.045, 0.07, 0.195, 0.225],
    [0, 1, 1, 0],
  );
  const markScale = useTransform(
    progress,
    [0.045, 0.07, 0.15, 0.225],
    [0.04, 0.12, 1, 0.62],
  );
  const closingOpacity = useTransform(
    progress,
    [0.13, 0.16, 0.18, 0.205],
    [0, 1, 1, 0],
  );
  const closingY = useTransform(progress, [0.13, 0.16, 0.205], [22, 0, -20]);
  const capabilityOpacity = useTransform(
    progress,
    [0.225, 0.265],
    [0, 1],
  );
  const capabilityY = useTransform(progress, [0.225, 0.265], [70, 0]);

  return (
    <section
      className="relative hidden h-[780svh] md:block motion-reduce:hidden"
      ref={sectionRef}
    >
      <div className="sticky top-0 h-svh overflow-hidden">
        <MarketingContainer className="relative h-full">
          <motion.div
            className="absolute inset-0 z-20 flex items-center justify-center"
            style={{
              opacity: introOpacity,
              y: introY,
            }}
          >
            <div className="mx-auto max-w-3xl text-center">
              <h2 className={marketingType.sectionTitle}>
                The context stays. The work keeps moving.
              </h2>
              <p className={`mt-4 ${marketingType.body}`}>
                Pearl remembers the decisions, keeps the open loops together,
                and can take the next step—whether you are at your desk or out
                in the world.
              </p>
            </div>
          </motion.div>

          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            inert
          >
            {SCENE_CARDS.map((card, index) => (
              <ScrollSceneCard
                card={card}
                index={index}
                key={card.id}
                progress={progress}
                reduceMotion={false}
              />
            ))}

            <motion.div
              className="absolute top-[43%] left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
              style={{
                opacity: markOpacity,
                scale: markScale,
              }}
            >
              <PearlIcon className="h-24 w-auto text-foreground" />
            </motion.div>
          </div>

          <motion.p
            className="absolute top-[57%] right-0 left-0 z-20 text-center text-xl font-medium tracking-tight sm:text-2xl"
            style={{
              opacity: closingOpacity,
              y: closingY,
            }}
          >
            Everything you’re carrying, in one place.
          </motion.p>

          <motion.div
            className="absolute inset-x-6 top-[10%] bottom-[5%] z-30 lg:inset-x-10"
            style={{ opacity: capabilityOpacity, y: capabilityY }}
          >
            <CapabilityPanel
              activeIndex={activeIndex}
              className="h-full"
            />
          </motion.div>
        </MarketingContainer>
      </div>
    </section>
  );
}

function MobileScrollScene() {
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });
  const progress = useSpring(scrollYProgress, {
    damping: 34,
    mass: 0.18,
    stiffness: 150,
  });
  const activeIndex = useActiveCapability(scrollYProgress, 0.22);
  const introOpacity = useTransform(
    progress,
    [0, 0.035, 0.075],
    [1, 1, 0],
  );
  const introY = useTransform(progress, [0.035, 0.075], [0, -20]);
  const cardsOpacity = useTransform(
    progress,
    [0.055, 0.085, 0.16, 0.2],
    [0, 1, 1, 0],
  );
  const cardsY = useTransform(progress, [0.055, 0.1, 0.2], [80, 0, 70]);
  const closingOpacity = useTransform(
    progress,
    [0.1, 0.13, 0.17, 0.2],
    [0, 1, 1, 0],
  );
  const capabilityOpacity = useTransform(
    progress,
    [0.19, 0.23],
    [0, 1],
  );
  const capabilityY = useTransform(progress, [0.19, 0.23], [60, 0]);

  return (
    <section
      className="relative h-[680svh] md:hidden motion-reduce:hidden"
      ref={sectionRef}
    >
      <div className="sticky top-0 h-svh overflow-hidden">
        <MarketingContainer className="relative h-full">
          <motion.div
            className="absolute inset-0 flex items-center justify-center"
            style={{ opacity: introOpacity, y: introY }}
          >
            <div className="mx-auto max-w-xl text-center">
              <h2 className={marketingType.sectionTitle}>
                The context stays. The work keeps moving.
              </h2>
              <p className={`mt-4 ${marketingType.body}`}>
                Pearl remembers the decisions, keeps the open loops together,
                and can take the next step—whether you are at your desk or out
                in the world.
              </p>
            </div>
          </motion.div>

          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-x-4 top-[16%] grid grid-cols-2 items-start justify-items-center gap-2"
            inert
            style={{ opacity: cardsOpacity, y: cardsY }}
          >
            {MOBILE_CARD_IDS.map((id) => {
              const cardDef = getMarketingChatCard(id);
              return (
                <div
                  className="origin-top"
                  key={id}
                  style={{
                    width: cardDef.width,
                    zoom: Math.min(1, 164 / cardDef.width),
                  }}
                >
                  <MarketingJsonCard spec={cardDef.spec} />
                </div>
              );
            })}
          </motion.div>

          <motion.p
            className="absolute right-4 bottom-[10%] left-4 text-center text-xl font-medium tracking-tight"
            style={{ opacity: closingOpacity }}
          >
            Everything you’re carrying, in one place.
          </motion.p>

          <motion.div
            className="absolute inset-x-4 top-20 bottom-4"
            style={{ opacity: capabilityOpacity, y: capabilityY }}
          >
            <CapabilityPanel
              activeIndex={activeIndex}
              className="h-full"
            />
          </motion.div>
        </MarketingContainer>
      </div>
    </section>
  );
}

export function ScrollWorkspaceSection() {
  return (
    <>
      <DesktopScrollScene />
      <MobileScrollScene />
      <ScreenReaderCapabilityList />
      <StaticCapabilityList />
    </>
  );
}
