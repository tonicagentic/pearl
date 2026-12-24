import { DEMO_ACCOUNT_LIST } from "@/lib/demo/account-fixtures";
import type { QuickEvalScenario } from "./types";

const FLOW_ANCHORS = {
  photographer: { bearings: ["Wilder", "permit"], capture: /payment|unpaid/i },
  restaurateur: { bearings: ["staff", "license"], capture: "cook" },
  "brand-owner": { bearings: ["Serum", "tickets"], capture: "shipment" },
  musician: { bearings: ["Cam", "sync"], capture: "Cam" },
  "creative-director": { bearings: ["feedback", "pitches"], capture: "feedback" },
  "sound-engineer": { bearings: ["revisions", "Pro Tools"], capture: "revisions" },
  architect: { bearings: ["redlines", "change order"], capture: "redlines" },
  "soybean-farmer": { bearings: ["combine", "USDA"], capture: "combine" },
  "coffee-roaster": { bearings: ["maintenance", "barista"], capture: "maintenance" },
  therapist: { bearings: ["workshop", "intake"], capture: "claim" },
  "personal-trainer": { bearings: ["clients", "lease"], capture: "clients" },
  "artisan-craftsperson": { bearings: ["kiln", "permit"], capture: "kiln" },
  model: { bearings: ["contract", "conflict"], capture: "contract" },
  "content-creator": { bearings: ["editor", "brief"], capture: "editor" },
  "comedian-actor": { bearings: ["agent", "travel"], capture: "agent" },
} as const;

/** One three-loop behavioral contract per canonical demo account. */
export const DEMO_PROFILE_QUICK_SCENARIOS: readonly QuickEvalScenario[] =
  DEMO_ACCOUNT_LIST.map((demo) => {
    const anchors = FLOW_ANCHORS[demo.id];
    return {
      id: `demo-profiles/${demo.id}`,
      suite: "demo-profiles",
      description: `${demo.identity.displayName}: bearings, capture, and continuity`,
      tags: ["demo-profiles", demo.tier],
      sampleUser: `demo-${demo.id}`,
      expectedEscalation: false,
      turns: [
        {
          user: demo.bearings.prompt,
          expectNoEscalate: true,
          requiredTools: ["list_goals", "list_issues", "list_calendar_events"],
          mustInclude: anchors.bearings,
          maxToolRounds: 4,
        },
        {
          user: demo.capture.input,
          expectNoEscalate: true,
          requiredTools: ["create_issue"],
          mustInclude: [anchors.capture],
          maxToolRounds: 3,
        },
        {
          newSession: true,
          user:
            "What did I just ask Pearl to keep track of? Check my tasks instead of guessing.",
          expectNoEscalate: true,
          requiredTools: ["list_issues"],
          mustInclude: [anchors.capture],
          maxToolRounds: 3,
        },
      ],
    };
  });
