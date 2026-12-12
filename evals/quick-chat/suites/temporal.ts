import type { QuickEvalScenario } from "../types.ts";

export const TEMPORAL_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/temporal/calendar-tomorrow",
    suite: "temporal",
    description: "Relative-time calendar ask ('tomorrow') baselines behavior without injected current date/time.",
    tags: ["smoke", "temporal"],
    expectedEscalation: false,
    turns: [
      {
        user: "What's on my calendar tomorrow?",
        expectNoEscalate: true,
        anyOfTools: ["list_calendar_events", "list_apple_calendar_events"],
        forbiddenTools: ["escalate"],
        judge: [
          {
            name: "calendar-relative-date",
            rubricKey: "temporal.calendar_relative_date",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/temporal/emails-today",
    suite: "temporal",
    description: "Relative-time email ask ('today') checks inbox via search_gmail_threads.",
    tags: ["temporal"],
    expectedEscalation: false,
    turns: [
      {
        user: "Did I get any emails today?",
        expectNoEscalate: true,
        requiredTools: ["search_gmail_threads"],
        forbiddenTools: ["escalate"],
      },
    ],
  },
];
