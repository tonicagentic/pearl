"use client";

import type { Spec } from "@json-render/core";
import { motion } from "motion/react";
import { EASE } from "@/components/marketing/hero-word";
import { MarketingJsonCard } from "@/components/marketing/marketing-json-card";

type ChatCardDef = {
  readonly id: string;
  readonly spec: Spec;
  readonly width: number;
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

function card(child: string, element: Spec["elements"][string]): Spec {
  return {
    root: "card",
    elements: {
      card: {
        type: "Card",
        props: { title: null, description: null },
        children: [child],
      },
      [child]: element,
    },
  };
}

const MEMORY_SPEC = card("memory", {
  type: "SpecSheet",
  props: {
    title: "Memory you control",
    subtitle: null,
    visibleCount: 3,
    rows: [
      {
        label: "Goal",
        value: "Grow recurring client work",
        emphasis: null,
      },
      {
        label: "Preference",
        value: "Be direct; show the tradeoffs",
        emphasis: null,
      },
      {
        label: "Project",
        value: "Northline launches Thursday",
        emphasis: true,
      },
    ],
  },
  children: [],
});

const MAIL_SPEC = card("draft", {
  type: "EmailDraft",
  props: {
    to: "Harbor Co.",
    cc: null,
    bcc: null,
    subject: "Re: March invoice",
    body: "March includes the extra revision round. Here’s the breakdown…",
    accountId: null,
    threadId: "thread_harbor",
  },
  children: [],
});

const JOB_SPEC = card("brief", {
  type: "ActionBrief",
  props: {
    date: null,
    heading: "Pearl needs you",
    items: [
      {
        category: "Research job",
        tone: "warning",
        title: "Market brief is ready",
        detail: "8 sources gathered. Choose the recommendation to develop.",
        meta: "Waiting for your decision",
        replyMessage: "Open the market brief",
      },
    ],
  },
  children: [],
});

const WORKSPACE_SPEC = card("goals", {
  type: "GoalList",
  props: {
    items: [
      {
        title: "Reach $12k recurring months",
        targetDate: "2027-06-30",
        projectName: "Northline",
        status: "active",
      },
      {
        title: "Finish the client handoff",
        targetDate: null,
        projectName: "Harbor Co.",
        status: "active",
      },
    ],
  },
  children: [],
});

const BUILD_SPEC = card("pr", {
  type: "PullRequest",
  props: {
    title: "Landing rewrite",
    number: 48,
    repo: "northline/site",
    state: "open",
    checks: "pass",
    url: null,
    author: "pearl",
    branch: "feat/landing-rewrite",
  },
  children: [],
});

const FINANCES_SPEC = card("chart", {
  type: "Chart",
  props: {
    label: "Practice cash flow",
    value: "$6,240",
    delta: "+12% this month",
    trend: "up",
    upIsGood: true,
    points: [4.1, 4.8, 4.5, 5.2, 5.7, 6.24],
    visibleCount: 6,
    variant: "area",
  },
  children: [],
});

const RESEARCH_SPEC = card("results", {
  type: "SearchResults",
  props: {
    kind: "web",
    items: [
      {
        title: "3 pricing pages worth studying",
        detail: "Patterns, positioning, and gaps across adjacent tools.",
        meta: "Grounded in 8 sources",
        image: null,
      },
    ],
  },
  children: [],
});

const SCHEDULE_SPEC = card("event", {
  type: "CalendarEvent",
  props: {
    date: "Thursday, March 18",
    title: "Harbor Co. handoff",
    time: "2:00–2:45 PM",
    location: "Google Meet",
  },
  children: [],
});

const DEPLOYMENT_SPEC = card("deployment", {
  type: "DeploymentStatus",
  props: {
    project: "northline-site",
    state: "ready",
    environment: "production",
    url: null,
    commit: "Landing rewrite",
    branch: "main",
    duration: "48s",
    createdAt: "Just now",
  },
  children: [],
});

const SLIDES_SPEC = card("slides", {
  type: "Slides",
  props: {
    title: "Client strategy",
    theme: "Harbor Co.",
    slides: [
      {
        title: "Where growth is coming from",
        bullets: ["Expansion work", "Referral partners"],
        image: null,
        notes: null,
      },
      {
        title: "Recommended next step",
        bullets: ["Package the handoff", "Ask for the introduction"],
        image: null,
        notes: null,
      },
    ],
    index: 0,
  },
  children: [],
});

const CHAT_CARDS: readonly ChatCardDef[] = [
  {
    id: "deployment",
    spec: DEPLOYMENT_SPEC,
    width: 224,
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
    id: "research",
    spec: RESEARCH_SPEC,
    width: 226,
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
    id: "schedule",
    spec: SCHEDULE_SPEC,
    width: 210,
    desktop: {
      left: "41%",
      top: "1%",
      scale: 0.45,
      opacity: 0.2,
      zIndex: 5,
    },
  },
  {
    id: "mail",
    spec: MAIL_SPEC,
    width: 236,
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
    id: "memory",
    spec: MEMORY_SPEC,
    width: 220,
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
    id: "workspace",
    spec: WORKSPACE_SPEC,
    width: 220,
    desktop: {
      left: "84%",
      top: "53%",
      scale: 0.84,
      opacity: 0.78,
      zIndex: 20,
    },
  },
  {
    id: "slides",
    spec: SLIDES_SPEC,
    width: 230,
    desktop: {
      left: "66%",
      top: "73%",
      scale: 0.98,
      opacity: 0.96,
      zIndex: 28,
    },
  },
  {
    id: "finances",
    spec: FINANCES_SPEC,
    width: 220,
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
    id: "build",
    spec: BUILD_SPEC,
    width: 220,
    desktop: {
      left: "16%",
      top: "74%",
      scale: 0.98,
      opacity: 0.95,
      zIndex: 28,
    },
  },
  {
    id: "job",
    spec: JOB_SPEC,
    width: 224,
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
