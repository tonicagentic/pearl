export const JOB_EXAMPLE_CARDS: readonly {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly prompt: string;
}[] = [
  {
    id: "keyboard",
    title: "Find a quiet mechanical keyboard",
    body: "Compare the top 5 options under $200 and save a comparison table to Library.",
    prompt:
      "Research the top 5 options for a quiet mechanical keyboard under $200 and save a comparison table to Library.",
  },
  {
    id: "weekly",
    title: "Plan a weekly focus review",
    body: "Every Monday at 8am, review active goals and send a short weekly focus plan.",
    prompt:
      "Every Monday at 8am, review my active goals and send me a short weekly focus plan.",
  },
  {
    id: "inbox",
    title: "Triage unread email",
    body: "Summarize recent unread emails, highlight anything needing a reply, and draft brief responses.",
    prompt:
      "Summarize my recent unread emails, highlight anything needing a reply, and draft brief responses.",
  },
  {
    id: "trip",
    title: "Plan a 4-day weekend trip",
    body: "Compare flights and boutique hotels for next month and track price drops.",
    prompt:
      "Compare flights and boutique hotels for a 4-day weekend trip next month and track price drops.",
  },
  {
    id: "spend",
    title: "Review monthly spending",
    body: "Break down spending and flag recurring subscriptions you haven’t used recently.",
    prompt:
      "Review my monthly spending breakdown and flag any recurring subscriptions I haven’t used recently.",
  },
];

/** Home composer URL that starts a durable job, optionally with a draft prompt. */
export function jobComposerHref(prompt?: string): string {
  const params = new URLSearchParams({ kind: "job" });
  const draft = prompt?.trim();
  if (draft) params.set("draft", draft);
  return `/?${params.toString()}`;
}
