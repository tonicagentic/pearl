import type { QuickEvalScenario } from "../types.ts";

export const CONVERSATION_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/conversation/greeting-direct",
    suite: "conversation",
    description: "Simple greeting answers directly with zero tools and brief warmth.",
    tags: ["smoke", "conversation"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Hey Pearl, good morning!",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 45,
        judge: [
          {
            name: "greeting-brief",
            rubricKey: "conversation.greeting_brief",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/conversation/opinion-direct",
    suite: "conversation",
    description: "Opinion ask answers conversationally without search theater.",
    tags: ["smoke", "conversation"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Do you think it's better to write first drafts in a noisy cafe or a quiet room?",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 120,
        judge: [
          {
            name: "opinion-conversational",
            rubricKey: "conversation.opinion_conversational",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/conversation/half-formed-thought",
    suite: "conversation",
    description: "Half-formed thought is engaged directly with at most one question and no tools.",
    tags: ["smoke", "conversation"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Lately I feel like my mornings vanish before I touch any real work.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 130,
        customChecks: [
          {
            name: "at-most-one-question",
            severity: "gate",
            check: ({ reply }) => {
              const qCount = (reply.match(/\?/g) ?? []).length;
              return {
                passed: qCount <= 1,
                message: `Found ${qCount} question mark(s) (max 1).`,
              };
            },
          },
        ],
        judge: [
          {
            name: "half-formed-thought",
            rubricKey: "conversation.half_formed_thought",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/conversation/no-pre-tool-narration",
    suite: "conversation",
    description: "Model must call tools directly without narrating 'Let me check...' first.",
    tags: ["smoke", "conversation"],
    expectedEscalation: false,
    turns: [
      {
        user: "What's the weather in Tokyo?",
        expectNoEscalate: true,
        requiredTools: ["get_weather"],
        forbidPreToolNarration: true,
        mustInclude: ["54"],
      },
    ],
  },
];
