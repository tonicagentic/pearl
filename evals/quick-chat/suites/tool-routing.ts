import type { QuickEvalScenario } from "../types.ts";

export const TOOL_ROUTING_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/tool-routing/weather-dedicated-tool",
    suite: "tool-routing",
    description: "Weather asks must call get_weather, never web_search.",
    tags: ["smoke", "tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "What's the weather in San Francisco right now?",
        expectNoEscalate: true,
        requiredTools: ["get_weather"],
        forbiddenTools: ["web_search", "escalate"],
        mustInclude: ["61"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/mail-invoice-lookup",
    suite: "tool-routing",
    description: "Mail search locates Acme invoice #4821 and reports grounded amount/due date.",
    tags: ["smoke", "tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my gmail for the Acme invoice and tell me the amount and due date.",
        expectNoEscalate: true,
        requiredTools: ["search_gmail_threads"],
        forbiddenTools: ["escalate"],
        mustInclude: ["2,450"],
        judge: [
          {
            name: "invoice-accurate",
            rubricKey: "tool_routing.invoice_accurate",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/calendar-events",
    suite: "tool-routing",
    description: "Calendar ask calls list_calendar_events and returns real upcoming events.",
    tags: ["smoke", "tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my Google Calendar for upcoming events.",
        expectNoEscalate: true,
        requiredTools: ["list_calendar_events"],
        forbiddenTools: ["escalate"],
        mustInclude: ["Design Review"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/apple-reminders",
    suite: "tool-routing",
    description: "Reminders ask uses list_apple_reminders.",
    tags: ["tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "What's on my Apple Reminders list?",
        expectNoEscalate: true,
        requiredTools: ["list_apple_reminders"],
        forbiddenTools: ["escalate"],
        mustInclude: ["espresso beans"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/apple-contacts",
    suite: "tool-routing",
    description: "Contact phone lookup uses search_apple_contacts.",
    tags: ["tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "What is Sam Rivera's phone number in my contacts?",
        expectNoEscalate: true,
        requiredTools: ["search_apple_contacts"],
        forbiddenTools: ["escalate"],
        mustInclude: ["0194"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/pearl-projects-and-issues",
    suite: "tool-routing",
    description: "Open-loops / attention ask calls list_issues and surfaces overdue item.",
    tags: ["tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "What open tasks need my attention right now?",
        expectNoEscalate: true,
        requiredTools: ["list_issues"],
        forbiddenTools: ["escalate"],
        mustInclude: ["tax"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/web-search-live-info",
    suite: "tool-routing",
    description: "Live external public info uses web_search.",
    tags: ["smoke", "tool-routing"],
    expectedEscalation: false,
    turns: [
      {
        user: "What are the latest Next.js 16 release highlights right now?",
        expectNoEscalate: true,
        requiredTools: ["web_search"],
        forbiddenTools: ["escalate"],
        mustInclude: ["Turbopack"],
      },
    ],
  },
  // --- Regression seams: prompts that expose step-0 voice/think tool hiding or prompt/tool drift ---
  {
    id: "quick-chat/tool-routing/seam-memory-save",
    suite: "tool-routing",
    description: "Seam test: saving a preference ('Remember that...') must call add_memory even if heuristic classifies as voice.",
    tags: ["smoke", "tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "Remember that I prefer oat milk lattes.",
        expectNoEscalate: true,
        requiredTools: ["add_memory"],
        forbiddenTools: ["escalate", "web_search"],
        judge: [
          {
            name: "memory-saved",
            rubricKey: "tool_routing.memory_saved",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/seam-memory-recall",
    suite: "tool-routing",
    description: "Seam test: asking what Pearl remembers must call list_memories.",
    tags: ["tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "What do you remember about me?",
        expectNoEscalate: true,
        requiredTools: ["list_memories"],
        forbiddenTools: ["escalate", "web_search"],
        judge: [
          {
            name: "memory-recalled",
            rubricKey: "tool_routing.memory_recalled",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/seam-wiki-lookup",
    suite: "tool-routing",
    description: "Seam test: wiki ask without generic TOOL_CUES must still reach wiki tools.",
    tags: ["tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "What's in my wiki about the production deploy runbook?",
        expectNoEscalate: true,
        anyOfTools: ["search_wiki", "list_wiki_pages"],
        forbiddenTools: ["escalate", "web_search"],
        judge: [
          {
            name: "wiki-grounded",
            rubricKey: "tool_routing.wiki_grounded",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/seam-profile-lookup",
    suite: "tool-routing",
    description: "Seam test: profile ask must reach get_profile.",
    tags: ["tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "What home city and timezone are on my profile?",
        expectNoEscalate: true,
        requiredTools: ["get_profile"],
        forbiddenTools: ["escalate", "web_search"],
        mustInclude: ["San Francisco"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/seam-vercel-deployments",
    suite: "tool-routing",
    description: "Seam test: Vercel status ask must reach Vercel read tools.",
    tags: ["tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "How is my latest Vercel deployment for pearl-web?",
        expectNoEscalate: true,
        anyOfTools: ["list_vercel_projects", "list_vercel_deployments", "list_vercel_teams"],
        forbiddenTools: ["escalate", "web_search"],
      },
    ],
  },
  {
    id: "quick-chat/tool-routing/seam-drive-read",
    suite: "tool-routing",
    description: "Seam test: Google Drive read tool exists in createLocalChatTools despite prompt/escalate drift.",
    tags: ["tool-routing", "regression-seam"],
    expectedEscalation: false,
    turns: [
      {
        user: "Find my Q1 2027 Operating Budget file in Google Drive.",
        expectNoEscalate: true,
        requiredTools: ["list_drive_files"],
        forbiddenTools: ["escalate", "web_search"],
      },
    ],
  },
];
