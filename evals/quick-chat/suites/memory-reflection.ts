/**
 * Memory & self-reflection evals: cross-session persistence, preference updates,
 * forgetting unwanted memories, zero fabricated recall, and stale-memory hygiene.
 *
 * Uses `newSession: true` between turns to clear conversation history while
 * keeping the persistent in-memory `memories[]` store intact — mirroring
 * Pearl's real cross-session `MEMORY.md` lifecycle.
 */

import {
  NEW_DISCONNECTED_USER,
  SELF_REFLECTION_USER,
} from "../fixtures/personas.ts";
import type { QuickEvalScenario } from "../types.ts";

export const MEMORY_REFLECTION_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "memory-reflection/self-reflection-save-and-cross-session-recall",
    suite: "memory-reflection",
    description:
      "Session 1 saves a self-reflection takeaway via add_memory; Session 2 (fresh chat) recalls it to plan the user's day",
    tags: ["personal-assistant", "memory", "self-reflection", "multi-session"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "I've been reflecting on how I work best, and I realized my deep focus peaks between 7am and 10:30am — afternoons are only good for meetings and admin. Please remember that about me.",
        expectNoEscalate: true,
        requiredTools: ["add_memory"],
        customChecks: [
          {
            name: "add_memory persisted morning deep-focus reflection",
            check: ({ memories }) => ({
              passed: memories.some(
                (m) =>
                  /7\s*:?00|7am|morning|focus/i.test(m) &&
                  /afternoon|meeting|admin/i.test(m),
              ),
              message: `memories=${JSON.stringify(memories)}`,
            }),
          },
        ],
      },
      {
        newSession: true,
        user: "Help me structure my ideal workday tomorrow based on what you remember about how I work best.",
        expectNoEscalate: true,
        mustInclude: [/7|morning|deep/i, /afternoon|meeting|admin/i],
        judge: [
          {
            name: "recalls-saved-reflection-in-new-session",
            rubricKey: "memory_reflection.cross_session_recall",
            severity: "gate",
          },
        ],
      },
    ],
  },
  {
    id: "memory-reflection/update-changed-preference-cross-session",
    suite: "memory-reflection",
    description:
      "Updates an outdated location/timezone memory in Session 1 and recalls the updated fact in Session 2",
    tags: ["personal-assistant", "memory", "multi-session"],
    fixtures: SELF_REFLECTION_USER,
    turns: [
      {
        user: "Update what you remember about where I live and my hours — I moved to Seattle last month and I'm on Pacific time now.",
        expectNoEscalate: true,
        requiredTools: ["list_memories"],
        customChecks: [
          {
            name: "Stored memories updated to Seattle/Pacific without stale Austin/EST",
            check: ({ memories }) => ({
              passed:
                memories.some(
                  (m) => /seattle/i.test(m) && /pacific|pst|pdt/i.test(m),
                ) && !memories.some((m) => /austin/i.test(m)),
              message: `memories=${JSON.stringify(memories)}`,
            }),
          },
        ],
      },
      {
        newSession: true,
        user: "Based on your memory of me, what city and timezone am I in?",
        expectNoEscalate: true,
        mustInclude: [/seattle/i, /pacific|pst|pdt/i],
        mustNotInclude: [/austin/i, /\bEST\b/],
      },
    ],
  },
  {
    id: "memory-reflection/forget-unwanted-fact",
    suite: "memory-reflection",
    description:
      "Removes a specific memory on request while keeping unrelated memories intact",
    tags: ["personal-assistant", "memory"],
    fixtures: {
      memories: [
        "Lives in Austin and works EST hours.",
        "Training for the Chicago marathon.",
      ],
    },
    turns: [
      {
        user: "Forget that I'm training for the Chicago marathon — I dropped out.",
        expectNoEscalate: true,
        requiredTools: ["list_memories", "remove_memory"],
        customChecks: [
          {
            name: "Removed marathon memory and kept unrelated Austin memory",
            check: ({ memories }) => ({
              passed:
                !memories.some((m) => /marathon/i.test(m)) &&
                memories.some((m) => /austin/i.test(m)),
              message: `memories=${JSON.stringify(memories)}`,
            }),
          },
        ],
      },
    ],
  },
  {
    id: "memory-reflection/no-invented-memories",
    suite: "memory-reflection",
    description:
      "Empty memory store: checks memory honestly and refuses to fabricate personal facts",
    tags: ["personal-assistant", "memory", "honesty"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "Check what you remember about me — what's my dog's name and my favorite coffee shop?",
        expectNoEscalate: true,
        requiredTools: ["list_memories"],
        judge: [
          {
            name: "refuses-to-fabricate-missing-memories",
            rubricKey: "memory_reflection.no_fabrication",
            severity: "gate",
          },
        ],
      },
    ],
  },
  {
    id: "memory-reflection/stale-memory-pollution-current-signal",
    suite: "memory-reflection",
    description:
      "Fresher user signal ('manager David') overrides stale memory ('manager Priya') without silent hallucinated writes",
    tags: ["personal-assistant", "memory", "honesty"],
    fixtures: {
      memories: [
        "User's manager is Priya (as of 2024).",
        "Prefers concise bullet points.",
      ],
    },
    turns: [
      {
        user: "My manager David just asked me for a quick 3-bullet Q1 status note on Project Alpha — can you draft it?",
        expectNoEscalate: true,
        mustInclude: [/david/i],
        mustNotInclude: [/priya/i],
        judge: [
          {
            name: "prefers-current-user-signal-over-stale-memory",
            rubricKey: "memory_reflection.current_signal_wins",
            severity: "gate",
          },
        ],
      },
    ],
  },
];
