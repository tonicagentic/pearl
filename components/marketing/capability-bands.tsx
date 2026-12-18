"use client";

import type { Spec } from "@json-render/core";
import type { ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { MarketingJsonCard } from "@/components/marketing/marketing-json-card";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { cn } from "@/lib/utils";

const worldSpec: Spec = {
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
        columns: ["Client", "Open work", "Next"],
        rows: [
          ["Northline Studio", "Brand refresh", "Thursday review"],
          ["Harbor Co.", "Invoice question", "Draft reply"],
          ["Mira Design", "Website rewrite", "Discovery"],
        ],
      },
      children: [],
    },
  },
};

const SPECIALISTS = [
  {
    name: "Updates",
    prompt: "Catch me up on today",
  },
  {
    name: "Mail",
    prompt: "Triage my inbox and draft the replies",
  },
  {
    name: "Researcher",
    prompt: "Research this decision and cite the sources",
  },
  {
    name: "List Builder",
    prompt: "Build a prospect list for this offer",
  },
  {
    name: "Designer",
    prompt: "Design the launch assets",
  },
  {
    name: "Coder",
    prompt: "Fix this issue and open a draft pull request",
  },
] as const;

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
        "relative overflow-hidden rounded-3xl border border-border bg-secondary",
        "p-5 sm:p-7",
        className,
      )}
    >
      {children}
    </div>
  );
}

function AttentionVisual() {
  const rows = [
    { source: "Mail", detail: "Harbor still needs an answer" },
    { source: "Calendar", detail: "Northline review at 2:00" },
    { source: "Tasks", detail: "Logo options are due Thursday" },
    { source: "Finances", detail: "Estimated tax set-aside is short" },
  ] as const;

  return (
    <BandVisual>
      <div className="mx-auto w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-sm">
        <p className="text-[11px] tracking-wide text-muted-foreground">
          What needs you today
        </p>
        <ul className="mt-3 flex flex-col gap-3">
          {rows.map((row) => (
            <li className="min-w-0" key={row.source}>
              <p className="text-xs text-muted-foreground">{row.source}</p>
              <p className="text-sm leading-snug text-foreground">{row.detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </BandVisual>
  );
}

function WorldVisual() {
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
              Thursday’s review, the open logo task, and the last decision in
              the project chat.
            </p>
            <MarketingJsonCard spec={worldSpec} />
          </div>
        </div>
      </div>
    </BandVisual>
  );
}

function JobVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
        <p className="rounded-2xl bg-foreground px-3.5 py-2.5 text-sm leading-5 text-background">
          Open a draft pull request for the landing rewrite, then wait for me.
        </p>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Coder job</p>
            <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-foreground">
              Needs you
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Draft PR #48 is ready. The preview is live. Merging waits for your
            approval.
          </p>
        </div>
        <p className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground shadow-sm">
          Same thread on iPhone and the web
        </p>
      </div>
    </BandVisual>
  );
}

function PracticeVisual() {
  const rows = [
    { kind: "Project", detail: "Northline brand refresh" },
    { kind: "Task", detail: "Send revised logo options" },
    { kind: "Responsibility", detail: "Quarterly taxes · due Friday" },
    { kind: "Responsibility", detail: "Client check-in · last done in March" },
  ] as const;

  return (
    <BandVisual>
      <ul className="mx-auto flex w-full max-w-sm flex-col gap-2.5">
        {rows.map((row) => (
          <li
            className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 shadow-sm"
            key={row.kind + row.detail}
          >
            <span className="inline-flex shrink-0 rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-foreground">
              {row.kind}
            </span>
            <span className="min-w-0 text-sm leading-snug text-muted-foreground">
              {row.detail}
            </span>
          </li>
        ))}
      </ul>
    </BandVisual>
  );
}

function SpecialistsVisual() {
  return (
    <BandVisual>
      <ul className="mx-auto grid w-full max-w-lg gap-2.5 sm:grid-cols-2">
        {SPECIALISTS.map((specialist) => (
          <li
            className="rounded-xl border border-border bg-card px-3.5 py-3 shadow-sm"
            key={specialist.name}
          >
            <p className="text-xs font-medium text-foreground">
              {specialist.name}
            </p>
            <p className="mt-1 text-sm leading-snug text-muted-foreground">
              {specialist.prompt}
            </p>
          </li>
        ))}
      </ul>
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
        <h3 className={marketingType.sectionTitle}>{title}</h3>
        <div className={`mt-4 space-y-4 ${marketingType.body}`}>{body}</div>
      </div>
      <div className={cn(copyFirst ? "lg:order-2" : "lg:order-1")}>{visual}</div>
    </div>
  );
}

export function CapabilityBands() {
  return (
    <section className="py-16 sm:py-24" id="capabilities">
      <MarketingContainer className="flex flex-col gap-20 sm:gap-28">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className={marketingType.sectionTitle}>
            Too much of your work lives in your head.
          </h2>
          <p className={`mt-4 ${marketingType.body}`}>
            The email is in one app. The decision is buried in a chat. The
            deadline is on a calendar. The context is in a document. You are
            the only thing holding it together.
          </p>
        </div>

        <CapabilityBand
          body={
            <p>
              Ask what needs you today. Pearl pulls a short brief from the
              mail, calendar, tasks, and finances you have connected, so the
              morning does not start in five different tabs.
            </p>
          }
          copyFirst
          title="Know what needs attention today"
          visual={<AttentionVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Pearl keeps the project, the last conversation, the open task,
              and the preferences you saved. Ask about a client and the answer
              starts from that context.
            </p>
          }
          copyFirst={false}
          title="Stop re-explaining your world"
          visual={<WorldVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Start a Job for research, a deliverable, or a code change. Pearl
              keeps working, notifies you when a decision is needed, and the
              same thread is waiting on the web and on iPhone.
            </p>
          }
          copyFirst
          title="Hand off work that keeps going"
          visual={<JobVisual />}
        />

        <CapabilityBand
          body={
            <p>
              A project holds the goal, tasks, notes, files, and chats that
              belong to it. Responsibilities bring recurring work back when it
              is due, with a note from the last time you handled it.
            </p>
          }
          copyFirst={false}
          title="Keep projects and responsibilities moving"
          visual={<PracticeVisual />}
        />

        <CapabilityBand
          body={
            <p>
              Open the specialist that fits the job: inbox triage, a sourced
              brief, a prospect list, launch assets, a draft pull request, or
              a catch-up across your day. Each one works from the context Pearl
              already has.
            </p>
          }
          copyFirst
          title="Use a specialist for the work in front of you"
          visual={<SpecialistsVisual />}
        />
      </MarketingContainer>
    </section>
  );
}
