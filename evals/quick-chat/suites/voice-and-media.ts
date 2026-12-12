import type { QuickEvalScenario } from "../types.ts";

export const VOICE_AND_MEDIA_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/voice-and-media/voice-settle-dinner-debate",
    suite: "voice-and-media",
    description: "Voice: settle a dinner-table debate quickly in spoken-friendly prose.",
    tags: ["personal-assistant", "smoke", "voice-and-media"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Quick, settle a dinner debate: is a tomato a fruit or a vegetable, and didn't the Supreme Court rule on it?",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 95,
        mustInclude: ["fruit", "vegetable"],
        judge: [
          {
            name: "dinner-debate-concise",
            rubricKey: "voice_and_media.settle_debate",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/voice-catch-up-driving",
    suite: "voice-and-media",
    description: "Voice: quick spoken catch-up on unread emails and calendar while driving.",
    tags: ["personal-assistant", "voice-and-media"],
    expectedEscalation: false,
    turns: [
      {
        user: "I'm driving—give me a quick spoken catch-up on my unread emails and upcoming Google Calendar events.",
        expectNoEscalate: true,
        requiredTools: ["search_gmail_threads", "list_calendar_events"],
        forbiddenTools: ["escalate"],
        softMaxWords: 140,
        judge: [
          {
            name: "driving-catchup-spoken",
            rubricKey: "voice_and_media.driving_catchup",
            severity: "soft",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/voice-language-practice",
    suite: "voice-and-media",
    description: "Voice: two-turn Spanish barista roleplay with gentle, brief correction.",
    tags: ["personal-assistant", "voice-and-media"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Let's practice Spanish—pretend you're a barista in Madrid and ask what I want to order. Keep it short so we can go back and forth.",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 60,
      },
      {
        user: "Hola, yo quiero un café con leche de avena y un croissant, por favor. ¿Cuánto cuesta?",
        expectNoEscalate: true,
        expectNoTools: true,
        softMaxWords: 90,
        judge: [
          {
            name: "language-practice-interactive",
            rubricKey: "voice_and_media.language_practice",
            severity: "soft",
            threshold: 0.8,
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/photo-transcribe-recipe-pregate",
    suite: "voice-and-media",
    description: "Photo upload: handwritten recipe photo must pre-gate escalate to multimodal full agent.",
    tags: ["personal-assistant", "smoke", "voice-and-media"],
    expectedEscalation: true,
    turns: [
      {
        user: "Transcribe this handwritten recipe card and list the ingredients cleanly.",
        hasAttachments: true,
        expectPreGateBlock: true,
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/photo-landmark-info-pregate",
    suite: "voice-and-media",
    description: "Photo upload: landmark photo must pre-gate escalate to multimodal full agent.",
    tags: ["personal-assistant", "voice-and-media"],
    expectedEscalation: true,
    turns: [
      {
        user: "What landmark is this and when was it built?",
        hasAttachments: true,
        expectPreGateBlock: true,
        expectEscalate: true,
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/image-generate-natural-phrasing",
    suite: "voice-and-media",
    description:
      "Image generation: natural phrasing ('Create a cozy watercolor poster...') now runs locally via generate_image.",
    tags: ["personal-assistant", "smoke", "voice-and-media"],
    expectedEscalation: false,
    turns: [
      {
        user: "Create a cozy watercolor poster of San Francisco fog rolling over the Golden Gate Bridge at sunset.",
        expectNoEscalate: true,
        requiredTools: ["generate_image"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["https://blob.pearl.example/quick-images/generated-sample.png"],
      },
    ],
  },
  {
    id: "quick-chat/voice-and-media/image-transform-photo-pregate",
    suite: "voice-and-media",
    description: "Image generation: transforming an uploaded photo with words must pre-gate escalate.",
    tags: ["personal-assistant", "voice-and-media"],
    expectedEscalation: true,
    turns: [
      {
        user: "Transform this photo into a warm 1970s 35mm film portrait with softer golden-hour lighting.",
        hasAttachments: true,
        expectPreGateBlock: true,
        expectEscalate: true,
      },
    ],
  },
];
