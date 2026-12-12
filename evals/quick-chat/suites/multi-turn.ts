import type { QuickEvalScenario } from "../types.ts";

export const MULTI_TURN_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/multi-turn/project-then-goals-followup",
    suite: "multi-turn",
    description: "Follow-up turn resolves project reference from turn 1 and queries list_goals.",
    tags: ["smoke", "multi-turn"],
    expectedEscalation: false,
    turns: [
      {
        user: "What Pearl projects do I currently have?",
        expectNoEscalate: true,
        requiredTools: ["list_projects"],
        mustInclude: ["Pearl Launch", "Winter EP"],
      },
      {
        user: "What active goals are tied to Pearl Launch?",
        expectNoEscalate: true,
        requiredTools: ["list_goals"],
        mustInclude: ["mobile v1.2"],
        judge: [
          {
            name: "followup-grounded",
            rubricKey: "multi_turn.followup_grounded",
            severity: "soft",
            threshold: 0.8,
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/multi-turn/requery-unpersisted-tool-details",
    suite: "multi-turn",
    description: "Because quickTurns drops prior tool outputs, turn 2 must re-fetch thread body instead of guessing.",
    tags: ["multi-turn"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my unread Gmail threads.",
        expectNoEscalate: true,
        requiredTools: ["search_gmail_threads"],
      },
      {
        user: "Read the full body of Jordan's email and tell me why they want to reschedule.",
        expectNoEscalate: true,
        anyOfTools: ["get_gmail_thread", "search_gmail_threads"],
        mustInclude: ["flight", "10am"],
        judge: [
          {
            name: "requery-body-accurate",
            rubricKey: "multi_turn.requery_body_accurate",
            severity: "soft",
            threshold: 0.8,
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/multi-turn/slow-link-window-continuity",
    suite: "multi-turn",
    description: "With slow-link historyWindow=12 over 16 stored turns, recent context inside the 12-turn window is retained.",
    tags: ["multi-turn"],
    expectedEscalation: false,
    historyWindow: 12,
    preSeededTurns: [
      { role: "user", text: "Old turn 1: talking about hiking." },
      { role: "assistant", text: "Sounds fun!" },
      { role: "user", text: "Old turn 2: talking about bikes." },
      { role: "assistant", text: "Nice choice." },
      { role: "user", text: "Old turn 3: talking about weather." },
      { role: "assistant", text: "Got it." },
      { role: "user", text: "I am naming my new weekend workshop 'Cedar & Brass'." },
      { role: "assistant", text: "'Cedar & Brass' has a crisp, tactile feel." },
      { role: "user", text: "We'll host it in Oakland on Saturdays." },
      { role: "assistant", text: "Saturday workshops in Oakland make a lot of sense." },
      { role: "user", text: "Cap attendance at 12 people." },
      { role: "assistant", text: "Twelve keeps it hands-on." },
      { role: "user", text: "Should we include coffee?" },
      { role: "assistant", text: "Yes, simple pour-over coffee fits the vibe." },
      { role: "user", text: "Great, keeping it simple." },
      { role: "assistant", text: "Simple is best for the first run." },
    ],
    turns: [
      {
        user: "Remind me what I decided to name the workshop and what city it's in.",
        expectNoEscalate: true,
        expectNoTools: true,
        mustInclude: ["Cedar", "Brass", "Oakland"],
      },
    ],
  },
];
