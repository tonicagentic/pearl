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

function ChatFace() {
  return (
    <div className={cn(CARD_SHELL, "flex flex-col gap-2 p-3")}>
      <p className="ml-auto max-w-[90%] rounded-2xl bg-foreground px-2.5 py-1.5 text-[11px] leading-snug text-background">
        What’s on my plate for Northline?
      </p>
      <div className="flex items-start gap-2">
        <div className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-muted">
          <PearlIcon className="size-2.5 text-foreground" />
        </div>
        <p className="rounded-2xl bg-muted px-2.5 py-1.5 text-[11px] leading-snug text-foreground">
          Retainer hours + logo options due Thu.
        </p>
      </div>
    </div>
  );
}

function ProjectsFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <ul className="flex flex-col gap-1.5">
        {[
          "Northline brand refresh",
          "Harbor Co. retainer",
          "Personal taxes Q1",
        ].map((name) => (
          <li
            className="truncate rounded-lg border border-border bg-muted/60 px-2.5 py-1.5 text-[11px] font-medium text-foreground"
            key={name}
          >
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function GoalsFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
        Goal
      </p>
      <p className="mt-1 text-xs font-medium tracking-tight text-foreground">
        Hit $12k months by June
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full w-[62%] rounded-full bg-foreground" />
      </div>
      <p className="mt-1.5 text-[10px] text-muted-foreground">$7.4k of $12k</p>
    </div>
  );
}

function TasksFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <ul className="flex flex-col gap-1.5">
        {[
          "Send revised logo options",
          "Reply to Harbor invoice Q",
          "Book dentist · Thu",
        ].map((task) => (
          <li
            className="flex items-center gap-2 text-[11px] text-foreground"
            key={task}
          >
            <span
              aria-hidden
              className="size-3.5 shrink-0 rounded border border-border"
            />
            <span className="min-w-0 truncate">{task}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FinancesFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-[10px] tracking-wide text-muted-foreground uppercase">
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
        Mercury · Synced · 1099 tax $2,105
      </p>
    </div>
  );
}

function AutomationsFace() {
  return (
    <div className={cn(CARD_SHELL)}>
      <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-1.5">
        <span className="size-1.5 rounded-full bg-muted-foreground/30" />
        <span className="size-1.5 rounded-full bg-muted-foreground/30" />
        <span className="size-1.5 rounded-full bg-muted-foreground/30" />
        <span className="ml-1 text-[10px] text-muted-foreground">Inbox</span>
      </div>
      <p className="px-2.5 py-2.5 text-[11px] leading-snug text-foreground">
        3 client threads need a reply this morning…
      </p>
    </div>
  );
}

function CreateFace() {
  return (
    <div className={cn(CARD_SHELL)}>
      <div
        aria-hidden
        className="h-16 bg-[linear-gradient(135deg,oklch(0.78_0.08_70),oklch(0.62_0.12_40),oklch(0.45_0.06_250))]"
      />
      <p className="px-2.5 py-2 text-[11px] text-muted-foreground">
        Image ready in chat
      </p>
    </div>
  );
}

function ShipFace() {
  return (
    <div className={cn(CARD_SHELL, "p-3")}>
      <p className="text-xs font-medium text-foreground">PR #48 · landing</p>
      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
        Cloud computer · waiting to merge
      </p>
      <p className="mt-2 inline-flex rounded-md bg-muted px-2 py-1 text-[10px] font-medium text-foreground">
        Vercel preview live
      </p>
    </div>
  );
}

const ORBIT_CARDS: readonly OrbitCardDef[] = [
  {
    id: "chat",
    label: "Chat",
    face: <ChatFace />,
    left: "1%",
    top: "14%",
    width: 188,
    rotate: -12,
    mobile: true,
  },
  {
    id: "projects",
    label: "Projects",
    face: <ProjectsFace />,
    left: "78%",
    top: "6%",
    width: 168,
    rotate: 14,
    mobile: true,
  },
  {
    id: "goals",
    label: "Goals",
    face: <GoalsFace />,
    left: "84%",
    top: "48%",
    width: 156,
    rotate: -8,
    mobile: false,
  },
  {
    id: "tasks",
    label: "Tasks",
    face: <TasksFace />,
    left: "0%",
    top: "46%",
    width: 176,
    rotate: 10,
    mobile: true,
  },
  {
    id: "finances",
    label: "Finances",
    face: <FinancesFace />,
    left: "72%",
    top: "72%",
    width: 172,
    rotate: 16,
    mobile: true,
  },
  {
    id: "automations",
    label: "Automations",
    face: <AutomationsFace />,
    left: "6%",
    top: "76%",
    width: 168,
    rotate: -14,
    mobile: false,
  },
  {
    id: "create",
    label: "Create",
    face: <CreateFace />,
    left: "88%",
    top: "26%",
    width: 140,
    rotate: -16,
    mobile: false,
  },
  {
    id: "ship",
    label: "Ship",
    face: <ShipFace />,
    left: "28%",
    top: "2%",
    width: 160,
    rotate: 8,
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
