import { CONNECTION_IDS, type ConnectionId } from "../connections/catalog";

/** Connection ids a custom agent may allowlist. */
export const AGENT_INTEGRATION_IDS = [...CONNECTION_IDS] as const;

export type AgentIntegrationId = (typeof AGENT_INTEGRATION_IDS)[number];

export const AGENT_INTEGRATION_LABELS: Record<AgentIntegrationId, string> = {
  gmail: "Gmail",
  calendar: "Google Calendar",
  drive: "Google Drive",
  docs: "Google Docs",
  slides: "Google Slides",
  sheets: "Google Sheets",
  "google-contacts": "Google Contacts",
  "google-cloud": "Google Cloud",
  github: "GitHub",
  vercel: "Vercel",
  expo: "Expo",
  neon: "Neon",
  betterstack: "Better Stack",
  slack: "Slack",
  outlook: "Outlook",
  notion: "Notion",
  figma: "Figma",
  sentry: "Sentry",
  stripe: "Stripe",
  posthog: "PostHog",
  brex: "Brex",
  resend: "Resend",
  docusign: "DocuSign",
};

export function isAgentIntegrationId(
  value: string,
): value is AgentIntegrationId {
  return (AGENT_INTEGRATION_IDS as readonly string[]).includes(value);
}

export function isConnectionIdIntegration(
  value: AgentIntegrationId,
): value is ConnectionId {
  return (CONNECTION_IDS as readonly string[]).includes(value);
}
