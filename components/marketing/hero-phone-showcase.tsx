"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { EASE } from "@/components/marketing/hero-word";
import { MarketingPhoneFrame } from "@/components/marketing/marketing-phone-frame";
import { usePrefersReducedMotion } from "@/components/marketing/use-prefers-reduced-motion";
import { cn } from "@/lib/utils";

const WIDGETS = [
  {
    title: "This week",
    detail: "3 need you",
    className: "bg-muted",
  },
  {
    title: "Inbox",
    detail: "Follow-up set",
    className: "bg-card",
  },
  {
    title: "Finances",
    detail: "Q2 tax Jun 15",
    className: "bg-card",
  },
  {
    title: "Thursday",
    detail: "Shoot confirmed",
    className: "bg-muted",
  },
] as const;

const FEED = [
  {
    title: "Harbor Co.",
    subtitle: "Maya confirmed Thursday at 8:00 AM",
    time: "2m",
    unread: true,
  },
  {
    title: "Northline",
    subtitle: "Lookbook review · Friday at 2:00 PM",
    time: "20m",
    unread: false,
  },
  {
    title: "Estimated tax",
    subtitle: "$2,105 to set aside for Q2",
    time: "1h",
    unread: false,
  },
  {
    title: "Proposal",
    subtitle: "Draft waiting in project chat",
    time: "3h",
    unread: false,
  },
] as const;

function HeroPhoneScreen() {
  return (
    <div className="bg-background px-3 pb-4 pt-3">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <PearlIcon className="size-5 text-foreground" />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            Pearl
          </span>
        </div>
        <div
          aria-hidden
          className="size-7 rounded-full bg-linear-to-br from-muted to-muted-foreground/30"
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {WIDGETS.map((widget) => (
          <div
            className={cn(
              "flex min-h-[72px] flex-col justify-between rounded-2xl border border-border p-2.5",
              widget.className,
            )}
            key={widget.title}
          >
            <p className="text-[10px] font-medium text-muted-foreground">
              {widget.title}
            </p>
            <p className="text-[11px] font-medium leading-snug text-foreground">
              {widget.detail}
            </p>
          </div>
        ))}
      </div>

      <ul className="mt-3 space-y-2">
        {FEED.map((item) => (
          <li
            className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2"
            key={item.title}
          >
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
              <PearlIcon className="size-3.5 text-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-foreground">
                {item.title}
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                {item.subtitle}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
              {item.unread ? (
                <span className="size-1.5 rounded-full bg-foreground" />
              ) : null}
              <span className="text-[9px] tabular-nums text-muted-foreground">
                {item.time}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FanPhone({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute left-1/2 top-0 w-[min(72vw,260px)] -translate-x-1/2",
        className,
      )}
    >
      <MarketingPhoneFrame>{children}</MarketingPhoneFrame>
    </div>
  );
}

function ConfirmationScreen() {
  return (
    <div className="min-h-[510px] px-4 py-5 text-sm leading-relaxed">
      <div className="mb-7 flex items-center justify-center gap-2 font-semibold">
        <PearlIcon className="size-4" /> Thursday’s shoot
      </div>
      <p className="ml-6 rounded-2xl bg-muted px-3 py-2">
        Let me know when Maya replies.
      </p>
      <p className="mt-5">I’ll watch for a reply from Harbor Co.</p>
      <div className="my-5 text-center text-xs text-muted-foreground">
        Today, 10:12 AM
      </div>
      <div className="mb-3 flex items-center gap-2 font-medium">
        <PearlIcon className="size-4" /> Booking confirmed
      </div>
      <p>Maya confirmed Thursday at 8:00 AM. You’re all set for Pier 7.</p>
      <div className="mt-4 rounded-2xl border p-3">
        <p className="font-semibold">Harbor Co. · Coastal campaign</p>
        <p className="text-xs text-muted-foreground">
          Thursday, 8:00 AM · Pier 7
        </p>
      </div>
    </div>
  );
}

export function HeroPhoneShowcase() {
  const reduceMotion = usePrefersReducedMotion();

  const screen = <HeroPhoneScreen />;

  return (
    <div
      aria-hidden
      className="relative mx-auto w-full max-w-4xl overflow-hidden pt-4"
      inert
    >
      <div className="relative mx-auto h-[490px] max-w-3xl sm:h-[530px]">
        <FanPhone className="z-10 -translate-x-[calc(50%+min(34vw,150px))] rotate-[-14deg] scale-[0.9] max-sm:hidden">
          {screen}
        </FanPhone>
        <FanPhone className="z-10 translate-x-[calc(-50%+min(34vw,150px))] rotate-[14deg] scale-[0.9] max-sm:hidden">
          {screen}
        </FanPhone>

        <motion.div
          className="absolute left-1/2 top-2 z-30 w-[min(78vw,292px)] -translate-x-1/2"
          initial={false}
          animate={reduceMotion ? { y: 0 } : { y: 32 }}
          whileInView={{ y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: reduceMotion ? 0 : 0.85, ease: EASE }}
        >
          <MarketingPhoneFrame>
            <ConfirmationScreen />
          </MarketingPhoneFrame>
        </motion.div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 h-28 bg-linear-to-t from-background to-transparent" />
    </div>
  );
}
