"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { EASE } from "@/components/marketing/hero-word";
import { cn } from "@/lib/utils";

type OrbitCardDef = {
  readonly id: string;
  readonly label: string;
  readonly face: ReactNode;
  /** Desktop absolute placement */
  readonly left: string;
  readonly top: string;
  readonly width: number;
  readonly rotate: number;
  /** Show on mobile under the copy */
  readonly mobile: boolean;
};

const CARD_SHELL =
  "overflow-hidden rounded-2xl border border-border bg-card shadow-[0_18px_50px_-24px_rgba(0,0,0,0.45)]";

function MemoryFace() {
  const rows = [
    { source: "Goal", detail: "Grow recurring client work" },
    { source: "Preference", detail: "Be direct; show the tradeoffs" },
    { source: "Project", detail: "Northline launch is Thursday" },
  ] as const;

  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-[10px] tracking-wide text-muted-foreground">
        Memory you control
      </p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {rows.map((row) => (
          <li className="min-w-0" key={row.source}>
            <p className="text-[10px] text-muted-foreground">{row.source}</p>
            <p className="text-[11px] font-medium leading-snug text-foreground">
              {row.detail}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MailFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] tracking-wide text-muted-foreground">Inbox</p>
        <p className="text-[10px] font-medium text-foreground">3 need a reply</p>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-foreground">
        Draft ready for the Harbor invoice question.
      </p>
      <p className="mt-2 inline-flex rounded-md bg-muted px-2 py-1 text-[10px] font-medium text-foreground">
        Review before sending
      </p>
    </div>
  );
}

function JobFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <div className="flex items-center gap-2">
        <div className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-muted">
          <PearlIcon className="size-2.5 text-foreground" />
        </div>
        <p className="text-[11px] font-medium text-foreground">Coder job</p>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-foreground">
        Draft pull request is ready. Shipping waits for you.
      </p>
      <p className="mt-2 inline-flex rounded-md bg-muted px-2 py-1 text-[10px] font-medium text-foreground">
        Pearl needs you
      </p>
    </div>
  );
}

function WorkspaceFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-xs font-medium leading-snug text-foreground">
        Northline brand refresh
      </p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {["Task · Logo options due Thu", "Wiki · Client handoff"].map((item) => (
          <li
            className="rounded-lg border border-border bg-muted/60 px-2.5 py-1.5 text-[11px] leading-snug text-foreground"
            key={item}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeployFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-[10px] tracking-wide text-muted-foreground">
        Build and run
      </p>
      <p className="mt-1 text-xs font-medium text-foreground">
        PR #48 · landing rewrite
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {["Vercel preview", "Expo build", "Sentry"].map((item) => (
          <span
            className="rounded-md bg-muted px-2 py-1 text-[10px] text-foreground"
            key={item}
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function FinancesFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-[10px] tracking-wide text-muted-foreground">
        This month
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div>
          <p className="text-[10px] text-muted-foreground">Income</p>
          <p className="text-sm font-medium tracking-tight text-foreground">
            $8,420
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">Spend</p>
          <p className="text-sm font-medium tracking-tight text-foreground">
            $2,180
          </p>
        </div>
      </div>
      <p className="mt-2 border-t border-border pt-2 text-[10px] text-muted-foreground">
        Estimated tax · $2,105
      </p>
    </div>
  );
}

const ORBIT_CARDS: readonly OrbitCardDef[] = [
  {
    id: "memory",
    label: "Knows your work",
    face: <MemoryFace />,
    left: "1%",
    top: "12%",
    width: 188,
    rotate: -10,
    mobile: true,
  },
  {
    id: "mail",
    label: "Mail",
    face: <MailFace />,
    left: "78%",
    top: "6%",
    width: 176,
    rotate: 12,
    mobile: true,
  },
  {
    id: "job",
    label: "Job",
    face: <JobFace />,
    left: "82%",
    top: "48%",
    width: 168,
    rotate: -8,
    mobile: true,
  },
  {
    id: "workspace",
    label: "Workspace",
    face: <WorkspaceFace />,
    left: "0%",
    top: "48%",
    width: 184,
    rotate: 8,
    mobile: true,
  },
  {
    id: "finances",
    label: "Finances",
    face: <FinancesFace />,
    left: "70%",
    top: "74%",
    width: 176,
    rotate: 14,
    mobile: false,
  },
  {
    id: "deploy",
    label: "Build and run",
    face: <DeployFace />,
    left: "6%",
    top: "76%",
    width: 176,
    rotate: -12,
    mobile: false,
  },
];

function OrbitCardShell({
  card,
  animate,
  reduceMotion,
  index,
}: {
  readonly card: OrbitCardDef;
  readonly animate: boolean;
  readonly reduceMotion: boolean;
  readonly index: number;
}) {
  const body = (
    <div className="flex flex-col items-center gap-2">
      <div style={{ width: card.width }}>{card.face}</div>
      <p className="text-center text-xs font-medium tracking-tight text-foreground/80">
        {card.label}
      </p>
    </div>
  );

  if (!animate) {
    return body;
  }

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
      <motion.div
        animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
        transition={
          reduceMotion
            ? undefined
            : {
                duration: 5.5 + (index % 3),
                ease: "easeInOut",
                repeat: Number.POSITIVE_INFINITY,
                delay: 1.2 + index * 0.15,
              }
        }
      >
        {body}
      </motion.div>
    </motion.div>
  );
}

export function HeroOrbitCards({
  animate,
  reduceMotion,
}: {
  readonly animate: boolean;
  readonly reduceMotion: boolean;
}) {
  return (
    <>
      {/* Desktop / tablet orbit */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden md:block"
      >
        {ORBIT_CARDS.map((card, index) => (
          <div
            className="absolute"
            key={card.id}
            style={{
              left: card.left,
              top: card.top,
              transform: `rotate(${card.rotate}deg)`,
            }}
          >
            <OrbitCardShell
              animate={animate}
              card={card}
              index={index}
              reduceMotion={reduceMotion}
            />
          </div>
        ))}
      </div>

      {/* Mobile: few cards under the copy, little rotation */}
      <div
        aria-hidden
        className="pointer-events-none mt-10 grid grid-cols-2 gap-4 px-1 md:hidden"
      >
        {ORBIT_CARDS.filter((card) => card.mobile).map((card, index) => (
          <div
            className="flex justify-center"
            key={card.id}
            style={{
              transform: `rotate(${index % 2 === 0 ? -4 : 5}deg)`,
            }}
          >
            <OrbitCardShell
              animate={animate}
              card={{ ...card, width: Math.min(card.width, 156) }}
              index={index}
              reduceMotion={reduceMotion}
            />
          </div>
        ))}
      </div>
    </>
  );
}
