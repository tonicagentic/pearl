/**
 * Structured connection metadata shared by eve tools, legacy chat, evals and
 * the inline Connect UI on web and mobile.
 */

export type QuickConnectionProvider =
  | "gmail"
  | "calendar"
  | "drive"
  | "github"
  | "vercel"
  | "finances"
  | "apple_calendar"
  | "apple_reminders"
  | "apple_contacts";

export type QuickConnectionPrompt = {
  readonly provider: QuickConnectionProvider;
  readonly label: string;
  /** POST endpoint to initiate one-click web OAuth, or null for iOS-only Apple sync. */
  readonly authorizeEndpoint:
    | "/api/google-accounts/authorize"
    | "/api/mailboxes/authorize"
    | "/api/connections/authorize"
    | null;
  /** Body `id` for `/api/connections/authorize`, or null for account-wide/iOS flows. */
  readonly connectionId: string | null;
  /** In-app Settings route for managing this connection. */
  readonly settingsPath: string;
  /** Human-readable Settings navigation path shown in prose and fallback UI. */
  readonly settingsLabel: string;
  /** Message sent when the user clicks "I've connected — continue". */
  readonly resumePrompt: string;
};

const CONNECTION_PROMPTS: Readonly<
  Record<QuickConnectionProvider, QuickConnectionPrompt>
> = {
  gmail: {
    provider: "gmail",
    label: "Gmail",
    authorizeEndpoint: "/api/google-accounts/authorize",
    connectionId: null,
    settingsPath: "/settings/connections",
    settingsLabel: "Settings → Connections → Google",
    resumePrompt: "I connected my Google account — go ahead and check now.",
  },
  calendar: {
    provider: "calendar",
    label: "Google Calendar",
    authorizeEndpoint: "/api/google-accounts/authorize",
    connectionId: null,
    settingsPath: "/settings/connections/calendar",
    settingsLabel: "Settings → Connections → Google Calendar",
    resumePrompt: "I connected my Google account — go ahead and check now.",
  },
  drive: {
    provider: "drive",
    label: "Google Drive",
    authorizeEndpoint: "/api/google-accounts/authorize",
    connectionId: null,
    settingsPath: "/settings/connections/drive",
    settingsLabel: "Settings → Connections → Google Drive",
    resumePrompt: "I connected my Google account — go ahead and check now.",
  },
  github: {
    provider: "github",
    label: "GitHub",
    authorizeEndpoint: "/api/connections/authorize",
    connectionId: "github",
    settingsPath: "/settings/connections/github",
    settingsLabel: "Settings → Connections → GitHub",
    resumePrompt: "I connected GitHub — go ahead and check now.",
  },
  vercel: {
    provider: "vercel",
    label: "Vercel",
    authorizeEndpoint: "/api/connections/authorize",
    connectionId: "vercel",
    settingsPath: "/settings/connections/vercel",
    settingsLabel: "Settings → Connections → Vercel",
    resumePrompt: "I connected Vercel — go ahead and check now.",
  },
  finances: {
    provider: "finances",
    label: "Pearl Finances",
    authorizeEndpoint: null,
    connectionId: null,
    settingsPath: "/finances",
    settingsLabel: "Finances → Connections",
    resumePrompt:
      "I linked my bank in Pearl Finances — go ahead and check my spending now.",
  },
  apple_calendar: {
    provider: "apple_calendar",
    label: "Apple Calendar",
    authorizeEndpoint: null,
    connectionId: null,
    settingsPath: "/settings/connections",
    settingsLabel: "Pearl iOS Settings → Apple Calendar",
    resumePrompt: "I enabled Apple Calendar in Pearl iOS Settings — check again now.",
  },
  apple_reminders: {
    provider: "apple_reminders",
    label: "Apple Reminders",
    authorizeEndpoint: null,
    connectionId: null,
    settingsPath: "/settings/connections",
    settingsLabel: "Pearl iOS Settings → Apple Reminders",
    resumePrompt: "I enabled Apple Reminders in Pearl iOS Settings — check again now.",
  },
  apple_contacts: {
    provider: "apple_contacts",
    label: "Apple Contacts",
    authorizeEndpoint: null,
    connectionId: null,
    settingsPath: "/settings/connections",
    settingsLabel: "Pearl iOS Settings → Apple Contacts",
    resumePrompt: "I enabled Apple Contacts in Pearl iOS Settings — check again now.",
  },
};

export function getQuickConnectionPrompt(
  provider: QuickConnectionProvider,
): QuickConnectionPrompt {
  return CONNECTION_PROMPTS[provider];
}

export function isQuickConnectionProvider(
  value: unknown,
): value is QuickConnectionProvider {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(CONNECTION_PROMPTS, value)
  );
}

/**
 * Standard tool return shape when a user's external source isn't connected yet.
 * Gives both the LLM (clear next step, no hallucination) and the UI (one-click
 * Connect card + resume button) structured metadata.
 */
export function buildNotConnectedToolResult(
  provider: QuickConnectionProvider,
  detail?: string,
) {
  const prompt = CONNECTION_PROMPTS[provider];
  const defaultMessage =
    prompt.authorizeEndpoint === null
      ? `${prompt.label} is not enabled yet. Enable it in ${prompt.settingsLabel}, then let me know and I'll continue.`
      : `${prompt.label} is not connected yet. Use the Connect ${prompt.label} button below (or ${prompt.settingsLabel}), then let me know and I'll continue.`;
  return {
    status: "not_connected" as const,
    provider: prompt.provider,
    label: prompt.label,
    settingsPath: prompt.settingsPath,
    settingsLabel: prompt.settingsLabel,
    authorizeEndpoint: prompt.authorizeEndpoint,
    connectionId: prompt.connectionId,
    resumePrompt: prompt.resumePrompt,
    error: detail && detail.trim().length > 0 ? detail : defaultMessage,
  };
}

/**
 * Resolve the local prompt by provider. Never use a URL or follow-up message
 * supplied by a tool result.
 */
export function extractConnectionPromptFromToolOutput(
  output: unknown,
): QuickConnectionPrompt | null {
  if (!output || typeof output !== "object") return null;
  const rec = output as Record<string, unknown>;

  if (
    rec.status === "not_connected" &&
    isQuickConnectionProvider(rec.provider)
  ) {
    return CONNECTION_PROMPTS[rec.provider];
  }

  // `list_mail_accounts` returns `{ status: "ok", accounts: [], connect: ... }`
  // when the user has not linked any mailbox yet.
  if (
    rec.connect &&
    typeof rec.connect === "object" &&
    isQuickConnectionProvider((rec.connect as Record<string, unknown>).provider)
  ) {
    return CONNECTION_PROMPTS[
      (rec.connect as Record<string, unknown>)
        .provider as QuickConnectionProvider
    ];
  }

  // `list_mail_accounts` may report mailbox rows even when none are connected.
  // In that case, still show the inline Gmail Connect card.
  if (rec.status === "ok" && Array.isArray(rec.mailboxes)) {
    const hasConnectedMailbox = rec.mailboxes.some((item) => (
      item &&
      typeof item === "object" &&
      (item as Record<string, unknown>).status === "connected"
    ));
    const hasReconnectableMailbox = rec.mailboxes.some((item) => (
      item &&
      typeof item === "object" &&
      (item as Record<string, unknown>).status === "not-connected"
    ));
    if (!hasConnectedMailbox && hasReconnectableMailbox) {
      return CONNECTION_PROMPTS.gmail;
    }
  }

  return null;
}

/** Both assistant-ui adapters project completed eve tool outputs as `result`. */
export function connectionPromptsForParts(parts: readonly {
  readonly type: string;
  readonly result?: unknown;
  readonly isError?: boolean;
  readonly isPreliminary?: boolean;
}[]): QuickConnectionPrompt[] {
  const prompts = new Map<QuickConnectionProvider, QuickConnectionPrompt>();
  for (const part of parts) {
    if (part.type !== "tool-call" || part.isError || part.isPreliminary) continue;
    const prompt = extractConnectionPromptFromToolOutput(part.result);
    if (prompt) prompts.set(prompt.provider, prompt);
  }
  return [...prompts.values()];
}
