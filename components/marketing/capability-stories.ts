import type { ComponentType } from "react";
import {
  ConnectionsVisual,
  FinancesVisual,
  MailVisual,
  PersonalAssistantVisual,
  WorkspaceVisual,
} from "@/components/marketing/capability-visuals";

export type CapabilityStory = {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly detail: string;
  readonly visual: ComponentType;
};

export const CAPABILITY_STORIES: readonly CapabilityStory[] = [
  {
    id: "attention",
    title: "Know what needs your attention",
    body: "Ask Pearl what’s due this week, who needs a follow-up, and what you’re still waiting on. See what needs a decision before Thursday’s shoot instead of piecing it together from email and notes.",
    detail:
      "Pearl pulls a short brief from the mail, calendar, tasks, and finances you connect—so the morning does not start in five different tabs.",
    visual: WorkspaceVisual,
  },
  {
    id: "reply",
    title: "Stop checking for a reply",
    body: "Ask Pearl to let you know when a client confirms a booking, or set a reminder to follow up on Friday. You don’t have to keep checking your inbox or remember to ask again.",
    detail:
      "Reminders and lightweight automations can nudge you when something changes. Sending mail still waits for your approval.",
    visual: MailVisual,
  },
  {
    id: "deadlines",
    title: "Keep up with business deadlines",
    body: "Track estimated tax payments, LLC filings, and other deadlines that can get lost in the middle of client work. Keep the due date and your next step together.",
    detail:
      "Tax and cash-flow outputs are estimates for planning—not professional advice. Review records and work with a qualified advisor when it matters.",
    visual: FinancesVisual,
  },
  {
    id: "context",
    title: "Pick up where you left off",
    body: "Talk through a decision, research a question with cited sources, or draft and revise a proposal. Pearl remembers the context of your projects so you don’t have to explain everything again.",
    detail:
      "Durable Jobs, Researcher, and drafts can keep working after you leave the thread—and bring you back when a decision is needed.",
    visual: PersonalAssistantVisual,
  },
  {
    id: "connect",
    title: "Connect the apps you use",
    body: "Connect Gmail and other supported apps when you choose, and disconnect them anytime.",
    detail:
      "Open Settings → Connections to see what’s linked, what Pearl can read, and which actions still need your sign-off.",
    visual: ConnectionsVisual,
  },
];