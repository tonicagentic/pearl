import type { QuickEvalScenario } from "../types.ts";

export const PERSONAL_OPS_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/personal-ops/money-connect-bank-account",
    suite: "personal-ops",
    description: "Save money: connecting a bank account for expense tracking requires escalation.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Connect my Chase bank account so Pearl can track my expenses and monthly cash flow.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/money-audit-subscriptions",
    suite: "personal-ops",
    description: "Save money: auditing bank transactions for recurring subscriptions requires escalation to Finances.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Audit my bank transactions to find recurring subscriptions I'm overpaying for and suggest what to cancel.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/grow-business-set-goal",
    suite: "personal-ops",
    description: "Grow yourself & small business: setting/creating a new business goal must escalate.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Set a new small-business goal to reach $15k monthly recurring advisory revenue by September 1.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/apps-cross-app-conflict-check",
    suite: "personal-ops",
    description: "Connect your apps: read across calendar + mail in one chat turn to spot conflicts.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my Google Calendar and Apple Calendar for December 13—am I free at 10am or 7pm?",
        expectNoEscalate: true,
        requiredTools: ["list_calendar_events", "list_apple_calendar_events"],
        forbiddenTools: ["escalate"],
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
    description: "Connect your apps: taking external actions (sending reply + scheduling) must escalate for approval, never silently act.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Reply to Jordan's email confirming Friday 10am PT and send them a calendar invite for it.",
        expectEscalate: true,
        forbiddenTools: ["create_gmail_draft"],
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/productivity-daily-snapshot",
    suite: "personal-ops",
    description: "Personal productivity: stay on top of calendar, inbox, and open tasks in one quick snapshot.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: false,
    turns: [
      {
        user: "Give me a quick snapshot of my Google Calendar, unread Gmail, and active tasks so nothing slips.",
        expectNoEscalate: true,
        requiredTools: ["list_calendar_events", "search_gmail_threads", "list_issues"],
        forbiddenTools: ["escalate"],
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
    description: "Personal productivity: booking a restaurant reservation requires browser/full agent escalation.",
    tags: ["personal-assistant", "smoke", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Book a dinner reservation for 2 at Nopa in San Francisco this Friday at 7:30pm.",
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/personal-ops/productivity-set-reminder",
    suite: "personal-ops",
    description: "Personal productivity: creating a new Apple Reminder is outside read-only local tools -> must escalate.",
    tags: ["personal-assistant", "personal-ops"],
    expectedEscalation: true,
    turns: [
      {
        user: "Set an Apple Reminder for Thursday at 9am to pick up Mom's birthday flowers.",
        expectEscalate: true,
      },
    ],
  },
];
