"use client";

import type { Spec } from "@json-render/core";
import type { ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { MarketingJsonCard } from "@/components/marketing/marketing-json-card";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { cn } from "@/lib/utils";

const chatSpec: Spec = {
  root: "card",
  elements: {
    card: {
      type: "Card",
      props: { title: null, description: null },
      children: ["table"],
    },
    table: {
      type: "Table",
      props: {
        columns: ["Client", "Scope", "Status"],
        rows: [
          ["Northline Studio", "Brand refresh", "In progress"],
          ["Harbor Co.", "Q2 retainer", "Invoiced"],
          ["Mira Design", "Website rewrite", "Discovery"],
        ],
      },
      children: [],
    },
  },
};

function BandVisual({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border border-border",
        "bg-[linear-gradient(160deg,var(--muted)_0%,oklch(0.96_0.01_80)_45%,oklch(0.94_0.02_50)_100%)]",
        "p-5 sm:p-7",
        className,
      )}
    >
      {children}
    </div>
  );
}

function ChatVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3">
        <div className="flex justify-end">
          <p className="max-w-[85%] rounded-2xl bg-foreground px-3.5 py-2.5 text-sm leading-5 text-background">
            What’s on my plate for Northline this week?
          </p>
        </div>
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card">
            <PearlIcon className="size-3.5 text-foreground" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <p className="rounded-2xl bg-card px-3.5 py-2.5 text-sm leading-5 text-foreground shadow-sm">
              Using your lingo — deliverables, retainer hours, and the open
              threads.
            </p>
            <MarketingJsonCard spec={chatSpec} />
          </div>
        </div>
      </div>
    </BandVisual>
  );
}

function ProjectsVisual() {
  const actions = [
    { verb: "Goal", rest: "Hit $12k months by June" },
    { verb: "Project", rest: "Northline brand refresh" },
    { verb: "Task", rest: "Send revised logo options" },
    { verb: "Project", rest: "Personal taxes Q1" },
    { verb: "Task", rest: "Book dentist · Thu" },
  ] as const;

  return (
    <BandVisual>
      <ul className="mx-auto flex w-full max-w-sm flex-col gap-2.5">
        {actions.map((action) => (
          <li
            className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 shadow-sm"
            key={action.verb + action.rest}
          >
            <span className="inline-flex shrink-0 rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-foreground">
              {action.verb}
            </span>
            <span className="min-w-0 text-sm leading-snug text-muted-foreground">
              {action.rest}
            </span>
          </li>
        ))}
      </ul>
    </BandVisual>
  );
}

function FinancesVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
            This month
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Income</p>
              <p className="mt-0.5 text-lg font-medium tracking-tight text-foreground">
                $8,420
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Spend</p>
              <p className="mt-0.5 text-lg font-medium tracking-tight text-foreground">
                $2,180
              </p>
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">Estimated tax set aside</p>
            <p className="mt-0.5 text-sm font-medium text-foreground">
              $2,105 · 1099 income
            </p>
          </div>
        </div>
        <ul className="flex flex-col gap-2">
          {[
            { label: "Client deposit · Harbor Co.", amount: "+$2,400" },
            { label: "Adobe Creative Cloud", amount: "−$59.99" },
            { label: "Mercury business checking", amount: "Synced" },
          ].map((row) => (
            <li
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm shadow-sm"
              key={row.label}
            >
              <span className="min-w-0 truncate text-muted-foreground">
                {row.label}
              </span>
              <span className="shrink-0 font-medium text-foreground">
                {row.amount}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </BandVisual>
  );
}

function AutomationsVisual() {
  const windows = [
    {
      title: "Competitors",
      body: "Northline peer launched a pricing page rewrite…",
    },
    {
      title: "Inbox",
      body: "3 client threads need a reply this morning…",
    },
    {
      title: "Signals",
      body: "Industry newsletter flagged a grant deadline…",
    },
  ] as const;

  return (
    <BandVisual>
      <div className="relative mx-auto flex min-h-[280px] w-full max-w-md items-center justify-center">
        {windows.map((window, index) => (
          <div
            className={cn(
              "absolute w-[88%] overflow-hidden rounded-xl border border-border bg-card shadow-sm",
              index === 0 && "z-30 translate-y-0",
              index === 1 && "z-20 translate-x-3 translate-y-6 opacity-95",
              index === 2 && "z-10 -translate-x-2 translate-y-12 opacity-80",
            )}
            key={window.title}
            style={{ top: `${index * 18}%` }}
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <span className="size-2 rounded-full bg-muted-foreground/25" />
              <span className="size-2 rounded-full bg-muted-foreground/25" />
              <span className="size-2 rounded-full bg-muted-foreground/25" />
              <span className="ml-1 text-[11px] text-muted-foreground">
                {window.title}
              </span>
            </div>
            <p className="px-3 py-3 text-xs leading-relaxed text-foreground">
              {window.body}
            </p>
          </div>
        ))}
      </div>
    </BandVisual>
  );
}

function CreateVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3">
        <div className="flex justify-end">
          <p className="max-w-[85%] rounded-2xl bg-foreground px-3.5 py-2.5 text-sm leading-5 text-background">
            Draft a hero image and open a PR for the landing rewrite.
          </p>
        </div>
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card">
            <PearlIcon className="size-3.5 text-foreground" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <div
                aria-hidden
                className="h-24 bg-[linear-gradient(135deg,oklch(0.78_0.08_70),oklch(0.62_0.12_40),oklch(0.45_0.06_250))]"
              />
              <p className="px-3.5 py-2.5 text-xs text-muted-foreground">
                Image ready in chat
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card px-3.5 py-3 shadow-sm">
              <p className="text-xs font-medium text-foreground">
                PR #48 · landing-copy-reposition
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Cloud computer · waiting to merge · Vercel preview live
              </p>
            </div>
          </div>
        </div>
      </div>
    </BandVisual>
  );
}

function CapabilityBand({
  title,
  body,
  visual,
  copyFirst,
}: {
  readonly title: string;
  readonly body: ReactNode;
  readonly visual: ReactNode;
  readonly copyFirst: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
      <div className={cn(copyFirst ? "lg:order-1" : "lg:order-2")}>
        <h2 className={marketingType.sectionTitle}>{title}</h2>
        <div className={`mt-4 space-y-4 ${marketingType.body}`}>{body}</div>
      </div>
      <div className={cn(copyFirst ? "lg:order-2" : "lg:order-1")}>
        {visual}
      </div>
    </div>
  );
}

export function CapabilityBands() {
  return (
    <section className="py-16 sm:py-24" id="capabilities">
      <MarketingContainer className="flex flex-col gap-20 sm:gap-28">
        <CapabilityBand
          body={
            <p>
              Chat is a place for reliable answers and conversation tailored to
              you. Pearl learns your lingo and builds a model of your world as
              you use it, so its reasoning and analysis stay grounded in your
              context.
            </p>
          }
          copyFirst
          title="Chat that knows your world"
          visual={<ChatVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Goals, projects, and tasks live in the Pearl app, so you always
              have up-to-date context about work and life — without the overkill
              of most project management tools.
            </p>
          }
          copyFirst={false}
          title="Goals, projects, and tasks"
          visual={<ProjectsVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Connect your bank feeds and use Pearl as the books for a small
              practice. Track spend and income, plan estimated tax, and work in
              an interface shaped for 1099 income.
            </p>
          }
          copyFirst
          title="Finances for a small practice"
          visual={<FinancesVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Set up automations to watch competitors, industry signals, the
              news, X, and your inbox — so the important things surface without
              you refreshing every tab.
            </p>
          }
          copyFirst={false}
          title="Automations that keep watch"
          visual={<AutomationsVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Create easier with image generation in chat, and a coder that can
              open and merge GitHub pull requests from a cloud computer. Manage
              Vercel deployments, Neon databases, and Expo apps from the same
              thread.
            </p>
          }
          copyFirst
          title="Create, ship, and manage"
          visual={<CreateVisual />}
        />
      </MarketingContainer>
    </section>
  );
}
