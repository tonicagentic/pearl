import type { Spec } from "@json-render/core";

export type MarketingChatCard = {
  readonly id: string;
  readonly spec: Spec;
  readonly width: number;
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

export const MARKETING_CHAT_CARDS = [
  {
    id: "memory",
    width: 220,
    spec: card("memory", {
      type: "SpecSheet",
      props: {
        title: "What needs you this week",
        subtitle: null,
        visibleCount: 3,
        rows: [
          {
            label: "Follow-up",
            value: "Harbor Co. invoice question",
            emphasis: true,
          },
          {
            label: "Waiting on",
            value: "Thursday shoot confirmation",
            emphasis: null,
          },
          {
            label: "Deadline",
            value: "Q2 estimated tax · Apr 15",
            emphasis: null,
          },
        ],
      },
      children: [],
    }),
  },
  {
    id: "mail",
    width: 236,
    spec: card("draft", {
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
    }),
  },
  {
    id: "job",
    width: 224,
    spec: card("brief", {
      type: "ActionBrief",
      props: {
        date: null,
        heading: "Heads-up from Pearl",
        items: [
          {
            category: "Reminder",
            tone: "warning",
            title: "Client confirmed Thursday’s shoot",
            detail: "Northline replied in Gmail. Location still needs a decision.",
            meta: "Set Friday if no shot list",
            replyMessage: "Open the thread",
          },
        ],
      },
      children: [],
    }),
  },
  {
    id: "workspace",
    width: 220,
    spec: card("goals", {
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
    }),
  },
  {
    id: "build",
    width: 220,
    spec: card("pr", {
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
    }),
  },
  {
    id: "finances",
    width: 220,
    spec: card("chart", {
      type: "Chart",
      props: {
        label: "Estimated tax reserve",
        value: "$2,105",
        delta: "Q2 due April 15",
        trend: "up",
        upIsGood: true,
        points: [4.1, 4.8, 4.5, 5.2, 5.7, 6.24],
        visibleCount: 6,
        variant: "area",
      },
      children: [],
    }),
  },
  {
    id: "research",
    width: 226,
    spec: card("results", {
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
    }),
  },
  {
    id: "schedule",
    width: 210,
    spec: card("event", {
      type: "CalendarEvent",
      props: {
        date: "Thursday, April 17",
        title: "Northline location scout",
        time: "2:00–4:00 PM",
        location: "On site",
      },
      children: [],
    }),
  },
  {
    id: "deployment",
    width: 224,
    spec: card("deployment", {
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
    }),
  },
  {
    id: "slides",
    width: 230,
    spec: card("slides", {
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
    }),
  },
] as const satisfies readonly MarketingChatCard[];

export type MarketingChatCardId =
  (typeof MARKETING_CHAT_CARDS)[number]["id"];

export function getMarketingChatCard(
  id: MarketingChatCardId,
): MarketingChatCard {
  return MARKETING_CHAT_CARDS.find((cardDef) => cardDef.id === id)!;
}
