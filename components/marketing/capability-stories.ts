import type { ComponentType } from "react";
import {
  BuildVisual,
  FinancesVisual,
  MailVisual,
  MobileWorkVisual,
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
    id: "assistant",
    title: "An assistant that gets to know you",
    body: "Ask how to do something, get an explanation, or talk through an idea. Pearl can use the goals, projects, responsibilities, and preferences you choose to save, so its answers become more useful to you over time.",
    detail:
      "Edit or forget saved memories, turn past-chat recall off, or use a temporary chat when you do not want anything carried forward. Researcher and List Builder can also find grounded sources, prospect lists, and competitor evidence.",
    visual: PersonalAssistantVisual,
  },
  {
    id: "mobile-work",
    title: "Take the work with you",
    body: "Start a durable Job from your iPhone, put the phone away, and return when Pearl has a result or needs a decision. The work continues on Pearl’s server; your phone becomes the place to follow along, open files, inspect the computer, and approve the next action.",
    detail:
      "Pearl can research the web, work with files, prepare reports and presentations, and interact with websites. Push notifications bring you back to the same thread when a Job needs you.",
    visual: MobileWorkVisual,
  },
  {
    id: "build",
    title: "Build and run products with Pearl",
    body: "The Coder specialist can work in a sandbox, change a GitHub repository, open a draft pull request, and publish a preview. From the same conversation, Pearl can help operate the services around the product.",
    detail:
      "Connect GitHub, Vercel, Expo, Neon, Better Stack, PostHog, Sentry, Stripe, Resend, or Figma as needed. Pushes, deployments, store submissions, and other consequential actions wait for your approval.",
    visual: BuildVisual,
  },
  {
    id: "mail",
    title: "Stay ahead of email without giving up your voice",
    body: "Connect Gmail and ask Pearl to summarize unread threads, find the messages that matter, gather an answer, turn a request into a task, or draft a response in context.",
    detail:
      "Mail is for communication, not autopilot. Pearl can propose archives, labels, and replies, but sending or changing mail waits for you to approve it.",
    visual: MailVisual,
  },
  {
    id: "workspace",
    title: "One place for what matters",
    body: "Keep goals, projects, tasks, notes, files, updates, and chats in one place designed to give an agent the context it needs. Use the wiki to document how your systems work and Responsibilities for recurring parts of work and life.",
    detail:
      "Add routines, a checklist for what “done” means, and a note from the last time you handled it. Scheduled Jobs can bring recurring work back without relying on your memory.",
    visual: WorkspaceVisual,
  },
  {
    id: "finances",
    title: "Finances for self-employed people",
    body: "Connect your accounts to understand income and spending, reconcile transactions, and plan what to set aside for estimated taxes. Pearl keeps the payment dates and the underlying work in the same place.",
    detail:
      "Financial and tax outputs are estimates. Review the underlying records and use a qualified professional for advice.",
    visual: FinancesVisual,
  },
];
