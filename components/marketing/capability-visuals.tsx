"use client";

import type { ReactNode } from "react";
import { PearlIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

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
        "relative overflow-hidden rounded-3xl border border-border bg-secondary p-5 sm:p-7",
        className,
      )}
    >
      {children}
    </div>
  );
}

function PhoneFrame({ children }: { readonly children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[292px] rounded-[2rem] border border-border bg-background p-2 shadow-sm">
      <div className="mx-auto mb-2 h-1.5 w-14 rounded-full bg-muted" />
      <div className="overflow-hidden rounded-[1.45rem] border border-border bg-card">
        {children}
      </div>
    </div>
  );
}

export function PersonalAssistantVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3">
        <div className="flex justify-end">
          <p className="max-w-[88%] rounded-2xl bg-foreground px-3.5 py-2.5 text-sm leading-5 text-background">
            Help me pressure-test the pricing for the new retainer.
          </p>
        </div>
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card">
            <PearlIcon className="size-3.5 text-foreground" />
          </div>
          <p className="rounded-2xl bg-card px-3.5 py-2.5 text-sm leading-5 text-foreground shadow-sm">
            Your goal is steadier recurring revenue without adding more client
            calls. Let’s compare a fixed scope with the usage-based option.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            ["Memory", "You can edit it"],
            ["Recall", "Past chats on"],
            ["Temporary", "Nothing saved"],
          ].map(([label, detail]) => (
            <div
              className="rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm"
              key={label}
            >
              <p className="text-[11px] text-muted-foreground">{label}</p>
              <p className="mt-0.5 text-xs font-medium text-foreground">
                {detail}
              </p>
            </div>
          ))}
        </div>
      </div>
    </BandVisual>
  );
}

export function MobileWorkVisual() {
  return (
    <BandVisual>
      <PhoneFrame>
        <div className="border-b border-border px-4 py-3">
          <p className="text-[11px] text-muted-foreground">Job · Researcher</p>
          <p className="mt-0.5 text-sm font-medium text-foreground">
            Market brief for Northline
          </p>
        </div>
        <div className="space-y-3 px-4 py-4">
          <p className="rounded-2xl bg-foreground px-3 py-2 text-xs leading-relaxed text-background">
            Compare the competitors, update the brief, and bring me back when
            it needs a decision.
          </p>
          <div className="rounded-2xl border border-border bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">
                Pearl kept working
              </p>
              <span className="rounded-md bg-muted px-2 py-1 text-[10px] font-medium text-foreground">
                Needs you
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Report ready · 8 sources · approval needed
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {["Open report", "View computer"].map((item) => (
              <div
                className="rounded-lg border border-border bg-background px-2 py-2 text-center text-[11px] text-foreground"
                key={item}
              >
                {item}
              </div>
            ))}
          </div>
        </div>
      </PhoneFrame>
    </BandVisual>
  );
}

export function BuildVisual() {
  return (
    <BandVisual>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">GitHub</p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                PR #48 · landing rewrite
              </p>
            </div>
            <span className="rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-foreground">
              Draft
            </span>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {[
              ["Vercel", "Preview is live"],
              ["Expo", "iOS build succeeded"],
              ["Sentry", "No new errors"],
              ["Neon", "Branch healthy"],
            ].map(([service, status]) => (
              <div
                className="rounded-xl border border-border bg-background px-3 py-2.5"
                key={service}
              >
                <p className="text-[11px] text-muted-foreground">{service}</p>
                <p className="mt-0.5 text-xs font-medium text-foreground">
                  {status}
                </p>
              </div>
            ))}
          </div>
        </div>
        <p className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground shadow-sm">
          Push, deploy, and store submission wait for your approval.
        </p>
      </div>
    </BandVisual>
  );
}

export function MailVisual() {
  return (
    <BandVisual>
      <PhoneFrame>
        <div className="border-b border-border px-4 py-3">
          <p className="text-[11px] text-muted-foreground">Mail specialist</p>
          <p className="mt-0.5 text-sm font-medium text-foreground">
            3 messages need a reply
          </p>
        </div>
        <div className="space-y-2.5 px-4 py-4">
          {[
            ["Harbor Co.", "Invoice question · draft ready"],
            ["Northline", "Review moved to Thursday"],
            ["Newsletter", "Archive proposed"],
          ].map(([sender, status]) => (
            <div
              className="rounded-xl border border-border bg-background px-3 py-2.5"
              key={sender}
            >
              <p className="text-xs font-medium text-foreground">{sender}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {status}
              </p>
            </div>
          ))}
          <div className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5">
            <p className="text-xs font-medium text-foreground">Send draft?</p>
            <p className="text-[11px] text-muted-foreground">Allow · Deny</p>
          </div>
        </div>
      </PhoneFrame>
    </BandVisual>
  );
}

export function WorkspaceVisual() {
  const rows = [
    ["Project", "Northline brand refresh"],
    ["Goal", "Reach $12k recurring months"],
    ["Task", "Send revised logo options"],
    ["Wiki", "How client handoff works"],
    ["Responsibility", "Quarterly taxes · due Friday"],
    ["Scheduled Job", "Monday practice review"],
  ] as const;

  return (
    <BandVisual>
      <ul className="mx-auto grid w-full max-w-lg gap-2.5 sm:grid-cols-2">
        {rows.map(([kind, detail]) => (
          <li
            className="rounded-xl border border-border bg-card px-3.5 py-3 shadow-sm"
            key={kind}
          >
            <p className="text-[11px] text-muted-foreground">{kind}</p>
            <p className="mt-1 text-sm leading-snug text-foreground">
              {detail}
            </p>
          </li>
        ))}
      </ul>
    </BandVisual>
  );
}

export function FinancesVisual() {
  return (
    <BandVisual>
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[11px] tracking-wide text-muted-foreground">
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
        </div>
        {[
          ["Reconciliation", "4 transactions need review"],
          ["Estimated tax", "$2,105 to set aside"],
          ["Next payment", "Due January 15"],
        ].map(([label, value]) => (
          <div
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3 shadow-sm"
            key={label}
          >
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-right text-xs font-medium text-foreground">
              {value}
            </p>
          </div>
        ))}
      </div>
    </BandVisual>
  );
}
