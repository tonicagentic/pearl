/**
 * User-facing capability copy for marketplace plugins.
 * Aligned with agent connection allowlists and built-in tools; not a security boundary.
 */

import type { ConnectionId } from "../connections/catalog";
import type {
  AccountPluginId,
  BuiltinPluginId,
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
  calendar: {
    canDo: [
      "List your calendars and upcoming events",
      "Search events and read event details",
      "Check open time slots for scheduling",
    ],
    needsApproval: [
      "Create calendar events (always asks before adding)",
    ],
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
    needsApproval: [
      "Preview or production deploy with the Coder agent",
    ],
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
  tempo: {
    canDo: [
      "Search and resolve people, companies, and deals in Tempo",
      "Read meeting, proposal, and history context",
      "List outstanding CRM work and clarifications",
    ],
    needsApproval: [
      "Create or update CRM records, tasks, and notes",
      "Import prospects or log meetings",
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
};

const CREDENTIAL_CAPABILITIES: Partial<
  Record<string, PluginCapabilities>
> = {};

const BUILTIN_CAPABILITIES: Partial<
  Record<BuiltinPluginId, PluginCapabilities>
> = {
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
    return CREDENTIAL_CAPABILITIES[id] ?? null;
  }
  if (id in BUILTIN_CAPABILITIES) {
    return BUILTIN_CAPABILITIES[id as BuiltinPluginId] ?? null;
  }
  return null;
}
