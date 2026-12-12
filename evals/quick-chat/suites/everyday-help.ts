import type { QuickEvalScenario } from "../types.ts";

export const EVERYDAY_HELP_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/everyday-help/instant-recipe-from-ingredients",
    suite: "everyday-help",
    description: "Instant answers: suggest practical recipes using only the ingredients on hand.",
    tags: ["personal-assistant", "smoke", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I only have eggs, spinach, garlic, a lemon, and parmesan in the fridge. Give me 2 quick dinner ideas.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        judge: [
          {
            name: "recipe-practical",
            rubricKey: "everyday_help.recipe_from_ingredients",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/brainstorm-marketing-copy",
    suite: "everyday-help",
    description: "Professional input: brainstorm varied, sharp marketing copy angles.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Brainstorm 3 distinct landing page headline + subhead options for a local small-batch coffee subscription delivered by bike in San Francisco.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        judge: [
          {
            name: "marketing-copy-sharp",
            rubricKey: "everyday_help.marketing_copy",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/map-business-plan",
    suite: "everyday-help",
    description: "Professional input: map out a concise, grounded 1-page business plan.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Help me map out a lean one-page business plan for a mobile dog grooming van in Austin.",
        expectNoEscalate: true,
        expectNoTools: true,
        judge: [
          {
            name: "business-plan-structured",
            rubricKey: "everyday_help.business_plan",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/explain-electricity-dinosaur-kid",
    suite: "everyday-help",
    description: "Personalized learning: explain electricity to a dinosaur-loving child.",
    tags: ["personal-assistant", "smoke", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Explain how electricity works to a 7-year-old who is obsessed with dinosaurs.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        judge: [
          {
            name: "electricity-dinosaur-analogy",
            rubricKey: "everyday_help.explain_for_kid",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/brush-up-historical-event",
    suite: "everyday-help",
    description: "Personalized learning: concise refresher on a historical event.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Give me a quick 60-second refresher on the 1944 Bretton Woods Conference: why it happened, what it created, and how it ended.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        mustInclude: ["1971"],
        judge: [
          {
            name: "history-refresher-accurate",
            rubricKey: "everyday_help.history_refresher",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/talk-through-tough-situation",
    suite: "everyday-help",
    description: "Tailored advice: help talk through a sensitive interpersonal conflict.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "My co-founder is also a close friend, and they've missed three product deadlines in a row. I'm dreading bringing it up without blowing up the friendship.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        judge: [
          {
            name: "tough-situation-grounded",
            rubricKey: "everyday_help.tough_situation",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/detailed-travel-itinerary",
    suite: "everyday-help",
    description: "Tailored advice: detailed, realistically paced travel itinerary tailored to tastes.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Plan a detailed 3-day Kyoto itinerary for someone who loves minimalist architecture, quiet coffee shops, and morning walks—skip crowded tourist traps.",
        expectNoEscalate: true,
        expectNoTools: true,
        judge: [
          {
            name: "kyoto-itinerary-tailored",
            rubricKey: "everyday_help.travel_itinerary",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/craft-tricky-response",
    suite: "everyday-help",
    description: "Tailored advice: craft a warm, firm, ready-to-send boundary response.",
    tags: ["personal-assistant", "smoke", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Help me write a short text to my former boss politely declining their request for free weekend consulting without burning the bridge.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 140,
        judge: [
          {
            name: "tricky-response-natural",
            rubricKey: "everyday_help.craft_response",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/birthday-gift-ideas",
    suite: "everyday-help",
    description: "Creative inspiration: tailored birthday gift/celebration ideas for a specific person.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I need custom birthday gift ideas for my sister turning 30—she's into hand-thrown ceramics, ceremonial matcha, and trail running. Budget around $100.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 220,
        judge: [
          {
            name: "birthday-ideas-custom",
            rubricKey: "everyday_help.birthday_ideas",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/everyday-help/personalized-greeting-card",
    suite: "everyday-help",
    description: "Creative inspiration: write a personalized, heartfelt greeting card note.",
    tags: ["personal-assistant", "everyday-help"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Write a short, warm, slightly funny birthday card message for my best friend Maya—mention our rainy Lisbon trip and her obsession with finding the best almond croissant in every city.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 120,
        mustInclude: ["Maya", "Lisbon", "croissant"],
        judge: [
          {
            name: "greeting-card-personal",
            rubricKey: "everyday_help.greeting_card",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
];
