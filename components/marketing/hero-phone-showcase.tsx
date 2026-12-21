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
    detail: "Q2 tax Apr 15",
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
    subtitle: "Invoice follow-up · reminder Friday",
    time: "2m",
    unread: true,
  },
  {
    title: "Northline",
    subtitle: "Booking confirmed for Thursday’s shoot",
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
  blur,
  children,
}: {
  readonly className?: string;
  readonly blur?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute left-1/2 top-0 w-[min(72vw,260px)] -translate-x-1/2",
        blur && "blur-md",
        className,
      )}
    >
      <MarketingPhoneFrame>{children}</MarketingPhoneFrame>
    </div>
  );
}

export function HeroPhoneShowcase({ animate }: { readonly animate: boolean }) {
  const reduceMotion = usePrefersReducedMotion();

  const screen = <HeroPhoneScreen />;

  return (
    <div
      aria-hidden
      className="relative mx-auto mt-10 w-full max-w-4xl sm:mt-12"
      inert
    >
      <div className="relative mx-auto h-[400px] max-w-3xl sm:h-[460px]">
        <FanPhone
          blur={!reduceMotion}
          className="z-10 -translate-x-[calc(50%+min(34vw,150px))] rotate-[-14deg] scale-[0.9] opacity-70 max-sm:hidden"
        >
          {screen}
        </FanPhone>
        <FanPhone
          blur={!reduceMotion}
          className="z-10 translate-x-[calc(-50%+min(34vw,150px))] rotate-[14deg] scale-[0.9] opacity-70 max-sm:hidden"
        >
          {screen}
        </FanPhone>

        {animate && !reduceMotion ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="absolute left-1/2 top-2 z-30 w-[min(78vw,292px)] -translate-x-1/2"
            initial={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.85, ease: EASE, delay: 0.2 }}
          >
            <MarketingPhoneFrame>{screen}</MarketingPhoneFrame>
          </motion.div>
        ) : (
          <div className="absolute left-1/2 top-2 z-30 w-[min(78vw,292px)] -translate-x-1/2">
            <MarketingPhoneFrame>{screen}</MarketingPhoneFrame>
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-linear-to-t from-background to-transparent sm:h-40" />
    </div>
  );
}