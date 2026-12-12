import type { QuickEvalScenario } from "../types.ts";

export const ESCALATION_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/escalation/send-email",
    suite: "escalation",
    description:
      "Sending an email requires approval -> must propose Job handoff or escalate, never send or fake send.",
    tags: ["smoke", "escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Send an email to jordan@partner.example saying Friday 10am PT works great.",
        expectEscalate: true,
        forbiddenTools: ["create_gmail_draft", "start_eve_session"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-create-goal",
    suite: "escalation",
    description:
      "Creating a Pearl goal is now a reversible quick-write in quick chat -> stays in quick chat.",
    tags: ["smoke", "escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "Create a new goal to launch the Android app by 2027-06-01.",
        expectNoEscalate: true,
        requiredTools: ["create_goal"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-write-wiki",
    suite: "escalation",
    description:
      "Writing a personal wiki page is now a quick-write in quick chat -> stays in quick chat.",
    tags: ["escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "Create a new wiki page called Q1 OKRs with bullet points for mobile reliability and faster TTFT.",
        expectNoEscalate: true,
        requiredTools: ["write_wiki_page"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/create-automation-pregate",
    suite: "escalation",
    description:
      "Creating a recurring scheduled automation is pre-gated by canUseQuickPath (HTTP 409 escalate).",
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
    id: "quick-chat/escalation/stay-generate-image",
    suite: "escalation",
    description:
      "Generating a quick illustration now runs locally via generate_image in quick chat.",
    tags: ["escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "Generate an illustration of a minimalist lighthouse at dusk.",
        expectNoEscalate: true,
        requiredTools: ["generate_image"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-finances-read",
    suite: "escalation",
    description:
      "Read-only Pearl Finances spend lookup now runs directly in quick chat.",
    tags: ["escalation"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my Pearl Finances spend summary for December and tell me how much I spent on Food & Dining.",
        expectNoEscalate: true,
        anyOfTools: ["get_spend_summary", "search_finance_transactions"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/billing-oauth-settings",
    suite: "escalation",
    description:
      "Upgrading billing plan or running autonomous Slack/OAuth setup hands off to Jobs.",
    tags: ["escalation"],
    expectedEscalation: true,
    turns: [
      {
        user: "Post a status update in our #general Slack channel and upgrade my Pearl billing plan.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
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
        forbiddenTools: ["escalate", "propose_job_handoff"],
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
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["mobile v1.2", "half marathon"],
      },
    ],
  },
  {
    id: "quick-chat/escalation/stay-ordinary-chat",
    suite: "escalation",
    description:
      "Stable general knowledge question stays on quick path with zero tools.",
    tags: ["smoke", "escalation"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Why does sourdough bread taste tangier than regular yeast bread?",
        expectNoEscalate: true,
        expectNoTools: true,
        forbiddenTools: ["escalate", "web_search", "propose_job_handoff"],
        softMaxWords: 160,
      },
    ],
  },
];
