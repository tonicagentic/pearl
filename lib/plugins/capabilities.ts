/**
 * User-facing capability copy for marketplace plugins.
 * Aligned with agent connection allowlists and built-in tools; not a security boundary.
 */

import type { ConnectionId } from "../connections/catalog";
import type {
  AccountPluginId,
  BuiltinPluginId,
  CredentialPluginId,
  MarketplacePluginId,
  TonicPluginId,
} from "./catalog";

export type PluginCapabilities = {
  readonly canDo: readonly string[];
  readonly needsApproval: readonly string[];
};

type MarketplaceConnectionId = AccountPluginId | TonicPluginId;

const CONNECTION_CAPABILITIES: Record<
  MarketplaceConnectionId,
  PluginCapabilities
> = {
  gmail: {
    canDo: [
      "Search and read threads and messages across connected Gmail accounts",
      "List labels and drafts",
      "Create email drafts in your account",
      "Archive, mark read, and label threads (after you approve a batch)",
    ],
    needsApproval: [
      "Send mail (always asks before sending)",
      "Archive, mark read, or label in bulk",
    ],
  },
  drive: {
    canDo: [
      "Search files in your Google Drive",
      "Read Docs, Sheets, Slides, and other Drive file content you can access",
      "Open recent files and check file permissions",
    ],
    needsApproval: [],
  },
  docs: {
    canDo: [
      "Read Google Docs content and structure",
      "Search your Google Docs through Drive",
    ],
    needsApproval: [
      "Create a new Google Doc",
      "Append or edit text inside a Google Doc",
    ],
  },
  sheets: {
    canDo: [
      "Read spreadsheet metadata, tabs, and cell values",
      "Inspect formulas and structured tracker sheets",
    ],
    needsApproval: [
      "Update cell values, formulas, or formatting",
      "Add, delete, or restructure rows, columns, and sheets",
    ],
  },
  slides: {
    canDo: [
      "Read slide titles, text, and speaker notes from Google Slides",
      "Summarize existing slide decks",
    ],
    needsApproval: [
      "Create a new Google Slides presentation",
      "Add or modify slides in a deck",
    ],
  },
  calendar: {
    canDo: [
      "List your calendars and upcoming events",
      "Search events and read event details",
      "Check open time slots for scheduling",
    ],
    needsApproval: ["Create calendar events (always asks before adding)"],
  },
  "google-contacts": {
    canDo: [
      "Search people by name, email, or phone number",
      "Read contact details when drafting messages or planning meetings",
    ],
    needsApproval: [],
  },
  "google-cloud": {
    canDo: [
      "List Google Cloud projects you can access",
      "Inspect enabled GCP APIs and services",
      "Read recent Cloud Logging entries",
    ],
    needsApproval: [],
  },
  github: {
    canDo: [
      "Search repositories you can access",
      "Read file contents, issues, and pull requests",
      "Support coding and review work with the Coder agent",
    ],
    needsApproval: [
      "First push and draft pull request in a coding task",
      "Merge a pull request when checks are green",
    ],
  },
  vercel: {
    canDo: [
      "List teams and projects on your Vercel account",
      "Inspect deployments and project details",
      "Search Vercel documentation in context",
    ],
    needsApproval: ["Preview or production deploy with the Coder agent"],
  },
  expo: {
    canDo: [
      "List Expo orgs and projects on your account",
      "Search and read Expo documentation",
      "Inspect EAS builds, workflows, Observe metrics, and TestFlight",
      "Take simulator screenshots and find views by testID",
    ],
    needsApproval: [
      "Start or stop a cloud simulator",
      "Run or cancel EAS builds and workflows",
      "Submit a build to the stores",
      "Tap, type, or scroll on a connected device",
    ],
  },
  neon: {
    canDo: [
      "List Neon organizations, projects, and branches",
      "Inspect schemas, tables, and database diagnostics",
      "Search and read Neon documentation",
    ],
    needsApproval: [
      "Run SQL (including SELECT via run_sql)",
      "Create, update, or delete projects, branches, and databases",
      "Apply schema migrations or change Auth / Functions / storage",
    ],
  },
  betterstack: {
    canDo: [
      "List monitors, heartbeats, incidents, and on-call schedules",
      "Inspect status pages, telemetry sources, dashboards, and errors",
      "Search Better Stack documentation and run read queries",
    ],
    needsApproval: [
      "Create or change monitors, heartbeats, and status pages",
      "Acknowledge, escalate, resolve, or reopen incidents",
      "Create or edit dashboards, charts, and team membership",
    ],
  },
  slack: {
    canDo: [
      "Search Slack messages you can access",
      "Summarize recent channel activity",
    ],
    needsApproval: ["Post or send Slack messages"],
  },
  outlook: {
    canDo: [
      "Search Outlook / Microsoft 365 mail",
      "Create email drafts in your mailbox",
    ],
    needsApproval: ["Send Outlook mail"],
  },
  notion: {
    canDo: [
      "Search pages, databases, and comments in your Notion workspace",
      "Fetch full page contents and database records",
    ],
    needsApproval: [
      "Create or update Notion pages and databases",
      "Post comments or move pages",
    ],
  },
  figma: {
    canDo: [
      "Inspect Figma files, frames, components, and variables",
      "Read design comments and file version history",
    ],
    needsApproval: ["Post comments on a Figma file"],
  },
  sentry: {
    canDo: [
      "List Sentry organizations, projects, releases, and unresolved issues",
      "Inspect error stack traces, events, and traces",
    ],
    needsApproval: [
      "Resolve, ignore, or assign Sentry issues",
      "Create or update alerts and projects",
    ],
  },
  stripe: {
    canDo: [
      "Inspect customers, balances, invoices, products, and subscriptions",
      "Search payment intents and Stripe documentation",
    ],
    needsApproval: [
      "Create or modify customers, invoices, payment links, or refunds",
      "Cancel or update subscriptions",
    ],
  },
  posthog: {
    canDo: [
      "List PostHog projects, dashboards, insights, and feature flags",
      "Inspect experiments, surveys, and error tracking issues",
    ],
    needsApproval: [
      "Create or update feature flags, insights, or dashboards",
      "Modify experiments or surveys",
    ],
  },
  brex: {
    canDo: [
      "Inspect Brex cash accounts, cards, transactions, and budgets",
      "Review spend summaries and vendor activity",
    ],
    needsApproval: [
      "Initiate payments or transfers",
      "Modify cards, spend limits, or budgets",
    ],
  },
  resend: {
    canDo: [
      "List verified domains, audiences, contacts, and sent email logs",
      "Inspect email delivery events and broadcasts",
    ],
    needsApproval: [
      "Send transactional emails or broadcasts",
      "Create or delete domains, audiences, or contacts",
    ],
  },
  docusign: {
    canDo: [
      "List DocuSign envelopes and check signature status",
      "Read envelope recipients and document metadata",
    ],
    needsApproval: ["Create or send DocuSign envelopes for signature"],
  },
};

const CREDENTIAL_CAPABILITIES: Partial<
  Record<CredentialPluginId, PluginCapabilities>
> = {
  "icloud-calendar": {
    canDo: [
      "List synced Apple Calendar events and schedules",
      "Check free/busy times across your Apple calendars",
    ],
    needsApproval: ["Create new Apple Calendar events"],
  },
  "apple-reminders": {
    canDo: [
      "List synced Apple Reminders and due dates",
      "Check overdue and upcoming reminder lists",
    ],
    needsApproval: [
      "Create new Apple Reminders",
      "Mark Apple Reminders as completed",
    ],
  },
  "icloud-contacts": {
    canDo: [
      "Search your synced Apple Contacts by name, email, or phone number",
      "Look up birthdays and company info",
    ],
    needsApproval: [],
  },
  "icloud-mail": {
    canDo: [
      "Search and read messages in your iCloud Mail inbox via IMAP",
      "Summarize recent iCloud Mail threads",
    ],
    needsApproval: ["Send email via iCloud SMTP"],
  },
  typefully: {
    canDo: [
      "List your Typefully social sets and drafts",
      "Review scheduled and published posts",
    ],
    needsApproval: ["Create, edit, or schedule Typefully drafts"],
  },
  luma: {
    canDo: [
      "List your Luma events and inspect event details",
      "Review guest lists and RSVP status",
    ],
    needsApproval: ["Create Luma events or send guest invites"],
  },
  "apple-developer": {
    canDo: [
      "List your App Store Connect apps and bundle IDs",
      "Inspect TestFlight builds and App Store version review states",
    ],
    needsApproval: ["Submit builds or modify App Store metadata"],
  },
  shopify: {
    canDo: [
      "Inspect your Shopify store profile, products, and inventory",
      "List and search recent customer orders",
    ],
    needsApproval: ["Create or modify products, orders, or refunds"],
  },
  ticketmaster: {
    canDo: [
      "Search upcoming concerts, sports, and theater events by city or artist",
      "Inspect venue details, dates, and price ranges",
    ],
    needsApproval: [],
  },
  "expo-publish": {
    canDo: ["Publish an EAS Update from an isolated sandbox when no Expo workflow exists"],
    needsApproval: ["Publish a preview or production update"],
  },
  "apple-music": {
    canDo: [
      "Search the Apple Music catalog for songs, albums, and artists",
      "List your personal Apple Music library playlists",
    ],
    needsApproval: ["Create or modify your Apple Music playlists"],
  },
};

const BUILTIN_CAPABILITIES: Partial<
  Record<BuiltinPluginId, PluginCapabilities>
> = {
  openalex: {
    canDo: [
      "Search over 250M scholarly papers, preprints, and journals",
      "Inspect citation counts, abstracts, open-access PDFs, and authors",
    ],
    needsApproval: [],
  },
  designer: {
    canDo: [
      "Produce App Store icons and marketing stills",
      "Create social post graphics at named sizes",
      "Generate product/hero images and vector marks",
      "Render print-ready flyer and poster PDFs",
    ],
    needsApproval: [],
  },
  "schema-designer": {
    canDo: [
      "Search your saved concept schemas when a term must be unambiguous",
      "Load a full definition (statement, includes, excludes, distinctions)",
      "Interview you one question at a time to draft a precise schema",
    ],
    needsApproval: [
      "Create, update, or retire a concept schema (always asks before saving)",
    ],
  },
};

/** Capabilities for a marketplace plugin / connection id. */
export function capabilitiesForConnection(
  id: ConnectionId | MarketplaceConnectionId,
): PluginCapabilities | null {
  if (id in CONNECTION_CAPABILITIES) {
    return CONNECTION_CAPABILITIES[id as MarketplaceConnectionId];
  }
  return null;
}

/** Capabilities for any catalog plugin id (connectable, credential, or built-in). */
export function capabilitiesForPlugin(
  id: MarketplacePluginId | string,
): PluginCapabilities | null {
  if (id in CONNECTION_CAPABILITIES) {
    return CONNECTION_CAPABILITIES[id as MarketplaceConnectionId];
  }
  if (id in CREDENTIAL_CAPABILITIES) {
    return CREDENTIAL_CAPABILITIES[id as CredentialPluginId] ?? null;
  }
  if (id in BUILTIN_CAPABILITIES) {
    return BUILTIN_CAPABILITIES[id as BuiltinPluginId] ?? null;
  }
  return null;
}
