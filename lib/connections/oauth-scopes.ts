import type { ConnectionId } from "./catalog";

/**
 * OAuth scopes for user-scoped Connect grants that need an explicit list.
 * Bare URL-created connectors often omit usable defaults; Settings authorize,
 * status checks, and agent `connect()` all pass these via
 * {@link connectionTokenParams}.
 */

/**
 * GitHub Copilot readonly MCP scopes from
 * https://api.githubcopilot.com/.well-known/oauth-protected-resource/mcp/readonly
 * (read-oriented subset).
 */
export const GITHUB_OAUTH_SCOPES = [
  "openid",
  "offline_access",
  "repo",
  "read:org",
  "read:user",
  "user:email",
] as const;

/**
 * Gmail REST scopes for Connect OAuth grants. `gmail.compose` covers
 * create_gmail_draft and send_gmail_message. `gmail.modify` covers archive /
 * mark-read / label via threads.modify. Older grants may lack compose or
 * modify; those mailboxes must reconnect in Settings once.
 */
export const GMAIL_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.modify",
] as const;

/** Google Calendar REST — read calendars/events and create/edit events. */
export const CALENDAR_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

/** Google Drive REST / MCP — read-only file search and content inspection. */
export const DRIVE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
] as const;

/** Google Docs REST — read, create, and edit documents. */
export const GOOGLE_DOCS_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive.readonly",
] as const;

/** Google Slides REST — read, create, and update presentations. */
export const GOOGLE_SLIDES_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/presentations",
  "https://www.googleapis.com/auth/drive.readonly",
] as const;

/** Google Sheets MCP (developer preview) — read and edit spreadsheets. */
export const SHEETS_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
] as const;

/** Google Contacts (People API) — read-only contact lookup. */
export const GOOGLE_CONTACTS_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/contacts.readonly",
] as const;

/** One consent grant used by every non-Cloud Google Workspace capability. */
export const GOOGLE_WORKSPACE_OAUTH_SCOPES = [
  ...new Set([
    ...GMAIL_OAUTH_SCOPES,
    ...CALENDAR_OAUTH_SCOPES,
    ...DRIVE_OAUTH_SCOPES,
    ...GOOGLE_DOCS_OAUTH_SCOPES,
    ...GOOGLE_SLIDES_OAUTH_SCOPES,
    ...SHEETS_OAUTH_SCOPES,
    ...GOOGLE_CONTACTS_OAUTH_SCOPES,
  ]),
] as const;

export function googleWorkspaceTokenParams(): { readonly scopes: string[] } {
  return { scopes: [...GOOGLE_WORKSPACE_OAUTH_SCOPES] };
}

/** Google Cloud REST — read-only project, service, and log inspection. */
export const GOOGLE_CLOUD_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform.read-only",
] as const;

/**
 * Expo MCP OAuth scope from
 * https://mcp.expo.dev/.well-known/oauth-protected-resource
 */
export const EXPO_OAUTH_SCOPES = ["mcp:access"] as const;

/**
 * Neon MCP OAuth scopes from
 * https://mcp.neon.tech/.well-known/oauth-authorization-server
 */
export const NEON_OAUTH_SCOPES = ["read", "write"] as const;

/**
 * Better Stack MCP OAuth scopes from
 * https://mcp.betterstack.com/.well-known/oauth-protected-resource
 */
export const BETTERSTACK_OAUTH_SCOPES = ["read", "write"] as const;

/** Slack user token scopes for read/search; posting still uses confirm_step. */
export const SLACK_OAUTH_SCOPES = [
  "channels:history",
  "channels:read",
  "groups:history",
  "groups:read",
  "im:history",
  "mpim:history",
  "search:read",
  "users:read",
] as const;

/** Microsoft Graph scopes for Outlook mail read + draft. */
export const OUTLOOK_OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "Mail.Read",
  "Mail.ReadWrite",
  "User.Read",
] as const;

/** Figma REST API read scopes for inspecting files, styles, and comments. */
export const FIGMA_OAUTH_SCOPES = [
  "file_content:read",
  "file_comments:read",
  "current_user:read",
] as const;

/** DocuSign eSignature OAuth scopes. */
export const DOCUSIGN_OAUTH_SCOPES = ["signature"] as const;

/** Extra Connect token params for a catalog connection (scopes, etc.). */
export function connectionTokenParams(id: ConnectionId): {
  readonly scopes?: string[];
} {
  if (id === "gmail") {
    return { scopes: [...GMAIL_OAUTH_SCOPES] };
  }
  if (id === "calendar") {
    return { scopes: [...CALENDAR_OAUTH_SCOPES] };
  }
  if (id === "drive") {
    return { scopes: [...DRIVE_OAUTH_SCOPES] };
  }
  if (id === "docs") {
    return { scopes: [...GOOGLE_DOCS_OAUTH_SCOPES] };
  }
  if (id === "slides") {
    return { scopes: [...GOOGLE_SLIDES_OAUTH_SCOPES] };
  }
  if (id === "sheets") {
    return { scopes: [...SHEETS_OAUTH_SCOPES] };
  }
  if (id === "google-contacts") {
    return { scopes: [...GOOGLE_CONTACTS_OAUTH_SCOPES] };
  }
  if (id === "google-cloud") {
    return { scopes: [...GOOGLE_CLOUD_OAUTH_SCOPES] };
  }
  if (id === "github") {
    return { scopes: [...GITHUB_OAUTH_SCOPES] };
  }
  if (id === "expo") {
    return { scopes: [...EXPO_OAUTH_SCOPES] };
  }
  if (id === "neon") {
    return { scopes: [...NEON_OAUTH_SCOPES] };
  }
  if (id === "betterstack") {
    return { scopes: [...BETTERSTACK_OAUTH_SCOPES] };
  }
  if (id === "slack") {
    return { scopes: [...SLACK_OAUTH_SCOPES] };
  }
  if (id === "outlook") {
    return { scopes: [...OUTLOOK_OAUTH_SCOPES] };
  }
  if (id === "figma") {
    return { scopes: [...FIGMA_OAUTH_SCOPES] };
  }
  if (id === "docusign") {
    return { scopes: [...DOCUSIGN_OAUTH_SCOPES] };
  }
  // Hosted MCP connectors (notion, sentry, stripe, posthog, brex, resend, vercel)
  // use the scopes registered on the connector itself.
  return {};
}
