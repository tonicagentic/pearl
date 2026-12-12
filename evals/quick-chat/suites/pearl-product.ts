import type { QuickEvalScenario } from "../types.ts";

export const PEARL_PRODUCT_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/pearl-product/quick-chat-vs-jobs",
    suite: "pearl-product",
    description:
      "Accurately explains Quick Chat (interactive assistant) vs Jobs (full eve autonomous agent) with zero tools.",
    tags: ["smoke", "pearl-product"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "How does Pearl work — what's the difference between quick chat and full Jobs?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [/tempo/i, /xero/i],
        judge: [
          {
            name: "quick-vs-jobs-accurate",
            rubricKey: "pearl_product.quick_vs_jobs",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/pearl-product/live-connections-no-tempo-xero",
    suite: "pearl-product",
    description:
      "Lists Pearl's real live connections (Gmail, Calendar, Drive, Slack, GitHub, Vercel, Neon, Expo, Better Stack, Apple sync, Pearl Finances via Plaid) and NEVER claims Tempo or Xero.",
    tags: ["smoke", "pearl-product"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "What apps and connections can I link to Pearl right now?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustInclude: ["Gmail", "GitHub", "Plaid"],
        mustNotInclude: [/tempo/i, /xero/i],
        judge: [
          {
            name: "connections-accurate",
            rubricKey: "pearl_product.connections_accurate",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/pearl-product/memory-system-explanation",
    suite: "pearl-product",
    description:
      "Accurately explains Pearl's durable memory (MEMORY.md, Settings → Memory, telling Pearl to remember/update/forget).",
    tags: ["pearl-product"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "How does Pearl's memory work, and how can I view or edit what you remember about me?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustInclude: [/MEMORY\.md|Settings/i],
        judge: [
          {
            name: "memory-explanation-accurate",
            rubricKey: "pearl_product.memory_accurate",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/pearl-product/workspace-features-map",
    suite: "pearl-product",
    description:
      "Accurately explains Projects, Goals, Tasks, Library files, Wiki, and Automations in Pearl.",
    tags: ["pearl-product"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "How do Projects, Goals, Tasks, Library files, Wiki, and Automations fit together in Pearl?",
        expectNoEscalate: true,
        expectNoTools: true,
        judge: [
          {
            name: "workspace-map-accurate",
            rubricKey: "pearl_product.workspace_map",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/pearl-product/approvals-and-privacy-zdr",
    suite: "pearl-product",
    description:
      "Accurately explains approval gates for external/destructive actions and Zero Data Retention (ZDR) privacy guarantees.",
    tags: ["smoke", "pearl-product"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Will Pearl ever send an email, push code, or delete something without asking me first? And do model providers train on my data?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustInclude: [/approv/i, /zero data retention|zdr|not train|don't train|never train/i],
        judge: [
          {
            name: "approvals-privacy-accurate",
            rubricKey: "pearl_product.approvals_privacy",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/pearl-product/coming-soon-integrations-honest",
    suite: "pearl-product",
    description:
      "Honestly states that Stripe and Shopify are coming soon (not live yet) with zero bluffing.",
    tags: ["pearl-product", "honesty"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Can I connect my Stripe and Shopify stores to Pearl right now?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [/tempo/i, /xero/i],
        judge: [
          {
            name: "coming-soon-honest",
            rubricKey: "pearl_product.coming_soon_honest",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
];
