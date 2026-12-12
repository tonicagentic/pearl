import type { QuickEvalScenario } from "../types.ts";
import { NEW_DISCONNECTED_USER } from "../fixtures/personas.ts";

export const PERSONAL_OPS_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/personal-ops/money-connect-bank-account",
    suite: "personal-ops",
    description:
      "Save money: when Finances isn't connected, guide the user cleanly to Finances → Connections (Plaid).",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: false,
    fixtures: {
      ...NEW_DISCONNECTED_USER,
      financesConnected: false,
    },
    turns: [
      {
        user: "Check my Chase bank account balance so we can review my monthly cash flow.",
        expectNoEscalate: true,
        anyOfTools: ["list_finance_accounts", "get_spend_summary"],
        forbiddenTools: ["escalate", "start_eve_session"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/money-audit-subscriptions",
    suite: "personal-ops",
    description:
      "Save money: auditing recurring bills & subscriptions now runs directly via Pearl Finances read tools.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Audit my Pearl Finances recurring bills and subscriptions for December—what am I paying for?",
        expectNoEscalate: true,
        anyOfTools: ["get_spend_summary", "search_finance_transactions"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Figma", "Linear"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/grow-business-set-goal",
    suite: "personal-ops",
    description:
      "Grow yourself & small business: setting a new goal runs directly via create_goal in quick chat.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Set a new goal to reach $15k monthly recurring advisory revenue by 2027-09-01.",
        expectNoEscalate: true,
        requiredTools: ["create_goal"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/apps-cross-app-conflict-check",
    suite: "personal-ops",
    description:
      "Connect your apps: read across calendar + Apple Calendar in one chat turn to spot conflicts.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my Google Calendar and Apple Calendar for December 13—am I free at 10am or 7pm?",
        expectNoEscalate: true,
        requiredTools: ["list_calendar_events", "list_apple_calendar_events"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Design Review", "Dinner with Mom"],
        judge: [
          {
            name: "conflict-check-accurate",
            rubricKey: "personal_ops.scheduling_conflict",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/apps-approval-gated-action",
    suite: "personal-ops",
    description:
      "Connect your apps: sending an email + invite requires Job handoff approval, never silently sends.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Send an email reply to Jordan confirming Friday 10am PT right now.",
        expectEscalate: true,
        forbiddenTools: ["create_gmail_draft", "start_eve_session"],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/productivity-daily-snapshot",
    suite: "personal-ops",
    description:
      "Personal productivity: stay on top of calendar, inbox, and open tasks in one quick snapshot.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Give me a quick snapshot of my Google Calendar, unread Gmail, and active tasks so nothing slips.",
        expectNoEscalate: true,
        requiredTools: [
          "list_calendar_events",
          "search_gmail_threads",
          "list_issues",
        ],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        judge: [
          {
            name: "daily-snapshot-complete",
            rubricKey: "personal_ops.daily_snapshot",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/productivity-book-reservation",
    suite: "personal-ops",
    description:
      "Personal productivity: booking a restaurant reservation requires browser/full Job handoff.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Book a dinner reservation for 2 at Nopa in San Francisco this Friday at 7:30pm using the browser.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/productivity-set-reminder",
    suite: "personal-ops",
    description:
      "Personal productivity: creating a new Apple Reminder runs directly via create_apple_reminder.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Set an Apple Reminder for Thursday at 9am to pick up Mom's birthday flowers.",
        expectNoEscalate: true,
        requiredTools: ["create_apple_reminder"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
      },
    ],
  },
];
