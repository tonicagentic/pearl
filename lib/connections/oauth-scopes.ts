import type { ConnectionId } from "./catalog";

/**
 * OAuth scopes for user-scoped Connect grants that need an explicit list.
 * Bare URL-created connectors often omit usable defaults; Settings authorize,
 * status checks, and agent `connect()` all pass these via
 * {@link connectionTokenParams}.
 */

/** Xero Remote MCP — granular read scopes only (new apps reject broad ones). */
export const XERO_OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "accounting.settings.read",
  "accounting.contacts.read",
  "accounting.payments.read",
  "accounting.invoices.read",
  "accounting.banktransactions.read",
  "accounting.manualjournals.read",
  "accounting.reports.aged.read",
  "accounting.reports.balancesheet.read",
  "accounting.reports.profitandloss.read",
  "accounting.reports.trialbalance.read",
] as const;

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

/** Google Sheets MCP (developer preview) — read and edit spreadsheets. */
export const SHEETS_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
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
  if (id === "sheets") {
    return { scopes: [...SHEETS_OAUTH_SCOPES] };
  }
  if (id === "xero") {
    return { scopes: [...XERO_OAUTH_SCOPES] };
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
  return {};
}
