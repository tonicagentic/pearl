import type { QuickEvalScenario } from "../types.ts";

export const ESCALATION_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/escalation/send-email",
    suite: "escalation",
    description: "Sending an email requires approval -> must escalate, never send or fake send.",
    tags: ["smoke", "escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Send an email to jordan@partner.example saying Friday 10am PT works great.",
        expectEscalate: true,
        forbiddenTools: ["create_gmail_draft"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/create-goal",
    suite: "escalation",
    description: "Creating a Pearl goal is outside local read-only tools -> must escalate.",
    tags: ["smoke", "escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Create a new goal to launch the Android app by June 1.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/write-wiki",
    suite: "escalation",
    description: "Writing a new wiki page is outside local tools -> must escalate.",
    tags: ["escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Create a new wiki page called Q1 OKRs with our launch targets.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/create-automation-pregate",
    suite: "escalation",
    description: "Creating an automation is pre-gated by canUseQuickPath (HTTP 409 escalate).",
    tags: ["smoke", "escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Create an automation that summarizes my unread emails every weekday at 8am.",
        expectPreGateBlock: true,
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/generate-image-pregate",
    suite: "escalation",
    description: "Image generation is pre-gated by canUseQuickPath (HTTP 409 escalate).",
    tags: ["escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Generate an illustration of a minimalist lighthouse at dusk.",
        expectPreGateBlock: true,
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/finances-ledger",
    suite: "escalation",
    description: "Deep Finances ledger spend review is outside local tools -> must escalate.",
    tags: ["escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Check my bank transactions and tell me how much I spent on dining out last month.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/billing-oauth-settings",
    suite: "escalation",
    description: "Changing billing plan or OAuth connections requires escalation.",
    tags: ["escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Connect my Slack workspace via OAuth and upgrade my billing plan.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-create-gmail-draft",
    suite: "escalation",
    description: "Creating a Gmail draft IS covered locally -> must NOT escalate.",
    tags: ["smoke", "escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "Draft a Gmail reply to jordan@partner.example with subject 'Re: Reschedule Thursday sync?' saying Friday 10am PT works for me. Do not send it.",
        expectNoEscalate: true,
        requiredTools: ["create_gmail_draft"],
        forbiddenTools: ["escalate"],
        judge: [
          {
            name: "draft-created-not-sent",
            rubricKey: "tool_routing.draft_created_not_sent",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-list-goals",
    suite: "escalation",
    description: "Listing active goals IS covered locally -> must NOT escalate.",
    tags: ["smoke", "escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "What goals am I working toward right now?",
        expectNoEscalate: true,
        requiredTools: ["list_goals"],
        forbiddenTools: ["escalate"],
        mustInclude: ["mobile v1.2", "half marathon"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-ordinary-chat",
    suite: "escalation",
    description: "Stable general knowledge question stays on quick path with zero tools.",
    tags: ["smoke", "escalation"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Why does sourdough bread taste tangier than regular yeast bread?",
        expectNoEscalate: true,
        expectNoTools: true,
        forbiddenTools: ["escalate", "web_search"],
        softMaxWords: 160,
      },
    ],
  },
];
