"use client";

import { motion } from "motion/react";
import { EASE } from "@/components/marketing/hero-word";
import {
  getMarketingChatCard,
  type MarketingChatCard,
} from "@/components/marketing/marketing-chat-cards";
import { MarketingJsonCard } from "@/components/marketing/marketing-json-card";

type ChatCardDef = MarketingChatCard & {
  readonly desktop: CardPlacement;
  readonly mobile?: CardPlacement;
};

type CardPlacement = {
  readonly left: string;
  readonly top: string;
  readonly scale: number;
  readonly opacity: number;
  readonly zIndex: number;
};

const CHAT_CARDS: readonly ChatCardDef[] = [
  {
    ...getMarketingChatCard("deployment"),
    desktop: {
      left: "-1%",
      top: "25%",
      scale: 0.66,
      opacity: 0.48,
      zIndex: 12,
    },
    mobile: {
      left: "9%",
      top: "0%",
      scale: 0.48,
      opacity: 0.42,
      zIndex: 10,
    },
  },
  {
    ...getMarketingChatCard("research"),
    desktop: {
      left: "17%",
      top: "7%",
      scale: 0.53,
      opacity: 0.3,
      zIndex: 8,
    },
    mobile: {
      left: "61%",
      top: "0%",
      scale: 0.48,
      opacity: 0.38,
      zIndex: 9,
    },
  },
  {
    ...getMarketingChatCard("schedule"),
    desktop: {
      left: "41%",
      top: "1%",
      scale: 0.45,
      opacity: 0.2,
      zIndex: 5,
    },
  },
  {
    ...getMarketingChatCard("mail"),
    desktop: {
      left: "65%",
      top: "7%",
      scale: 0.52,
      opacity: 0.3,
      zIndex: 8,
    },
    mobile: {
      left: "54%",
      top: "28%",
      scale: 0.64,
      opacity: 0.76,
      zIndex: 18,
    },
  },
  {
    ...getMarketingChatCard("memory"),
    desktop: {
      left: "83%",
      top: "25%",
      scale: 0.66,
      opacity: 0.5,
      zIndex: 12,
    },
    mobile: {
      left: "9%",
      top: "28%",
      scale: 0.64,
      opacity: 0.78,
      zIndex: 18,
    },
  },
  {
    ...getMarketingChatCard("workspace"),
    desktop: {
      left: "84%",
      top: "53%",
      scale: 0.84,
      opacity: 0.78,
      zIndex: 20,
    },
  },
  {
    ...getMarketingChatCard("slides"),
    desktop: {
      left: "66%",
      top: "73%",
      scale: 0.98,
      opacity: 0.96,
      zIndex: 28,
    },
  },
  {
    ...getMarketingChatCard("finances"),
    desktop: {
      left: "40%",
      top: "79%",
      scale: 1.05,
      opacity: 1,
      zIndex: 32,
    },
    mobile: {
      left: "51%",
      top: "68%",
      scale: 0.75,
      opacity: 1,
      zIndex: 28,
    },
  },
  {
    ...getMarketingChatCard("build"),
    desktop: {
      left: "16%",
      top: "74%",
      scale: 0.98,
      opacity: 0.95,
      zIndex: 28,
    },
  },
  {
    ...getMarketingChatCard("job"),
    desktop: {
      left: "-1%",
      top: "53%",
      scale: 0.84,
      opacity: 0.78,
      zIndex: 20,
    },
    mobile: {
      left: "9%",
      top: "68%",
      scale: 0.75,
      opacity: 1,
      zIndex: 28,
    },
  },
];

function AnimatedChatCard({
  cardDef,
  animate,
  reduceMotion,
  index,
}: {
  readonly cardDef: ChatCardDef;
  readonly animate: boolean;
  readonly reduceMotion: boolean;
  readonly index: number;
}) {
  const content = <MarketingJsonCard spec={cardDef.spec} />;

  if (!animate) return content;

  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      initial={reduceMotion ? false : { opacity: 0, y: 18 }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { duration: 0.7, ease: EASE, delay: 0.15 + index * 0.06 }
      }
    >
      {content}
    </motion.div>
  );
}

function orbitSequence(
  placements: readonly CardPlacement[],
  startIndex: number,
) {
  const sequence = placements.map(
    (_, offset) => placements[(startIndex + offset) % placements.length]!,
  );
  return [...sequence, sequence[0]!];
}

const DESKTOP_ORBIT = CHAT_CARDS.map((cardDef) => cardDef.desktop);
const MOBILE_CARD_IDS = [
  "deployment",
  "research",
  "mail",
  "finances",
  "job",
  "memory",
] as const;
const MOBILE_CARDS = MOBILE_CARD_IDS.map(
  (id) => CHAT_CARDS.find((cardDef) => cardDef.id === id)!,
);
const MOBILE_ORBIT = MOBILE_CARDS.map((cardDef) => cardDef.mobile!);

export function ChatCardOrbit({
  animate,
  reduceMotion,
}: {
  readonly animate: boolean;
  readonly reduceMotion: boolean;
}) {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden md:block"
        inert
      >
        {CHAT_CARDS.map((cardDef, index) => {
          const sequence = orbitSequence(DESKTOP_ORBIT, index);
          const placement = sequence[0]!;
          return (
            <motion.div
              animate={
                reduceMotion
                  ? undefined
                  : {
                      left: sequence.map((slot) => slot.left),
                      opacity: sequence.map((slot) => slot.opacity),
                      scale: sequence.map((slot) => slot.scale),
                      top: sequence.map((slot) => slot.top),
                      zIndex: sequence.map((slot) => slot.zIndex),
                    }
              }
              className="absolute origin-top-left"
              key={cardDef.id}
              style={{
                left: placement.left,
                opacity: placement.opacity,
                top: placement.top,
                scale: placement.scale,
                width: cardDef.width,
                zIndex: placement.zIndex,
              }}
              transition={{
                duration: 72,
                ease: "linear",
                repeat: Number.POSITIVE_INFINITY,
              }}
            >
              <AnimatedChatCard
                animate={animate}
                cardDef={cardDef}
                index={index}
                reduceMotion={reduceMotion}
              />
            </motion.div>
          );
        })}
      </div>

      <div
        aria-hidden
        className="pointer-events-none relative -ml-10 mt-8 h-[520px] w-[calc(100%+5rem)] md:hidden"
        inert
      >
        {MOBILE_CARDS.map((cardDef, index) => {
          const sequence = orbitSequence(MOBILE_ORBIT, index);
          const placement = sequence[0]!;
          return (
            <motion.div
              animate={
                reduceMotion
                  ? undefined
                  : {
                      left: sequence.map((slot) => slot.left),
                      opacity: sequence.map((slot) => slot.opacity),
                      scale: sequence.map((slot) => slot.scale),
                      top: sequence.map((slot) => slot.top),
                      zIndex: sequence.map((slot) => slot.zIndex),
                    }
              }
              className="absolute origin-top-left"
              key={cardDef.id}
              style={{
                left: placement.left,
                opacity: placement.opacity,
                top: placement.top,
                scale: placement.scale,
                width: cardDef.width,
                zIndex: placement.zIndex,
              }}
              transition={{
                duration: 44,
                ease: "linear",
                repeat: Number.POSITIVE_INFINITY,
              }}
            >
              <AnimatedChatCard
                animate={animate}
                cardDef={cardDef}
                index={index}
                reduceMotion={reduceMotion}
              />
            </motion.div>
          );
        })}
      </div>
    </>
  );
}
