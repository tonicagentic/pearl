export type EmptyStatePrompt = {
  readonly id: string;
  readonly emoji: string;
  readonly title: string;
  readonly body: string;
  readonly cta: string;
  readonly prompt: string;
};

/**
 * Shared chat-empty-state starters across web and mobile.
 * Prompts are complete, editable requests to avoid mode-specific branches.
 */
export const EMPTY_STATE_PROMPTS: readonly EmptyStatePrompt[] = [
  {
    id: "attention",
    emoji: "🧭",
    title: "What needs my attention?",
    body: "Review goals, projects, responsibilities, and recent work, then suggest my next three steps.",
    cta: "Plan today",
    prompt:
      "Look at my goals, active projects, responsibilities, and recent work. Tell me what needs my attention today and suggest the next three steps.",
  },
  {
    id: "decision",
    emoji: "⚖️",
    title: "Pressure-test a decision",
    body: "Ask clarifying questions, show tradeoffs, and recommend a next step.",
    cta: "Think it through",
    prompt:
      "Help me think through a decision I’m stuck on. Ask what you need to know, show me the tradeoffs, and recommend a next step.",
  },
  {
    id: "market",
    emoji: "🔎",
    title: "Research my market",
    body: "Compare competitor pricing and positioning with grounded sources.",
    cta: "Research",
    prompt:
      "Research my competitors’ pricing and positioning, cite the strongest sources, and show me the gaps I could use.",
  },
  {
    id: "email",
    emoji: "✉️",
    title: "Catch me up on email",
    body: "Identify what needs a response and draft replies for approval.",
    cta: "Review inbox",
    prompt:
      "Review my unread email, tell me what needs a response, and draft replies for me to approve.",
  },
  {
    id: "prospects",
    emoji: "🎯",
    title: "Build a prospect list",
    body: "Find qualified companies and explain why each one fits.",
    cta: "Find prospects",
    prompt:
      "Find 25 companies that match my ideal customer, explain why each fits, and organize them into a prospecting list.",
  },
  {
    id: "deliverable",
    emoji: "📝",
    title: "Prepare client-ready work",
    body: "Turn notes and files into a proposal with a clear recommendation.",
    cta: "Draft deliverable",
    prompt:
      "Turn my notes and files into a client-ready proposal with a clear recommendation, scope, and next steps.",
  },
] as const;
