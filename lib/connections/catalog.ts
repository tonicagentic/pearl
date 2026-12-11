// Public connection names and server-only setup requirements. Credentials and
// connector UIDs never leave the server through the status endpoint.
export const CONNECTION_IDS = [
  "gmail",
  "calendar",
  "drive",
  "github",
  "vercel",
  "expo",
  "neon",
  "betterstack",
  "xero",
  "tempo",
  "sheets",
  "slack",
  "outlook",
] as const;

export type ConnectionId = (typeof CONNECTION_IDS)[number];

export type ConnectionState =
  | "unavailable"
  | "available"
  | "unknown"
  | "connected"
  | "not-connected";

export type ConnectionStatus = {
  readonly id: ConnectionId;
  readonly label: string;
  readonly status: ConnectionState;
  readonly detail?: string;
  /** Safe display name for the linked provider account (email, login, …). */
  readonly accountLabel?: string;
};

export type ConnectionConfiguration = {
  readonly id: ConnectionId;
  readonly label: string;
  readonly connector: string | null;
  readonly reason: string;
};

const LABELS: Record<ConnectionId, string> = {
  gmail: "Gmail",
  calendar: "Google Calendar",
  drive: "Google Drive",
  github: "GitHub",
  vercel: "Vercel",
  expo: "Expo",
  neon: "Neon",
  betterstack: "Better Stack",
  xero: "Xero",
  tempo: "Tempo",
  sheets: "Google Sheets",
  slack: "Slack",
  outlook: "Outlook",
};

const OPT_IN_ENV: Record<ConnectionId, string> = {
  gmail: "GMAIL_CONNECTOR",
  calendar: "CALENDAR_CONNECTOR",
  drive: "DRIVE_CONNECTOR",
  github: "GITHUB_CONNECTOR",
  vercel: "VERCEL_CONNECTOR",
  expo: "EXPO_CONNECTOR",
  neon: "NEON_CONNECTOR",
  betterstack: "BETTERSTACK_CONNECTOR",
  xero: "XERO_CONNECTOR",
  tempo: "TEMPO_CONNECTOR",
  sheets: "SHEETS_CONNECTOR",
  slack: "SLACK_CONNECTOR",
  outlook: "OUTLOOK_CONNECTOR",
};

export function connectionConfiguration(
  id: ConnectionId,
  env: NodeJS.ProcessEnv = process.env,
): ConnectionConfiguration {
  const label = LABELS[id];
  const envKey = OPT_IN_ENV[id];
  const connector = env[envKey]?.trim() || null;
  return {
    id,
    label,
    connector,
    reason: connector
      ? "Connector is not attached to this project or environment."
      : `A ${label} MCP connector has not been configured.`,
  };
}

// The subject must match the user principal emitted by lib/eve-auth.ts.
// Vercel Connect keys durable grants by this identity across devices/restarts.
export function connectionSubjectForUser(userId: string) {
  return { type: "user" as const, id: userId, issuer: "better-auth" };
}

export function isConnectionId(value: unknown): value is ConnectionId {
  return typeof value === "string" && CONNECTION_IDS.some((id) => id === value);
}
