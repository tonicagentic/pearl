/**
 * Display catalog for Connections & Plugins. OAuth account wiring stays in
 * lib/connections/catalog; this file is UI labels, copy, and sections only.
 */

import type { ConnectionId } from "../connections/catalog";

export type AccountPluginId =
  | "gmail"
  | "drive"
  | "calendar"
  | "docs"
  | "slides"
  | "sheets"
  | "google-contacts"
  | "google-cloud"
  | "github"
  | "vercel"
  | "expo"
  | "neon"
  | "betterstack"
  | "slack"
  | "outlook"
  | "notion"
  | "figma"
  | "sentry"
  | "stripe"
  | "posthog"
  | "brex"
  | "resend"
  | "docusign";

export type TonicPluginId = never;

export type BuiltinPluginId =
  | "browser"
  | "search"
  | "openalex"
  | "coder"
  | "projects"
  | "researcher"
  | "list-builder"
  | "updates"
  | "analyst"
  | "designer"
  | "schema-designer"
  | "plan"
  | "tax";

/** Non-OAuth / dynamic-store / Apple-native account plugins. */
export type CredentialPluginId =
  | "icloud-calendar"
  | "apple-reminders"
  | "icloud-contacts"
  | "icloud-mail"
  | "typefully"
  | "luma"
  | "apple-developer"
  | "shopify"
  | "ticketmaster"
  | "apple-music"
  | "expo-publish";

export type ComingSoonPluginId = "pearl-cloud" | "postgres" | "x";

export type MarketplacePluginId =
  | AccountPluginId
  | TonicPluginId
  | BuiltinPluginId
  | CredentialPluginId
  | ComingSoonPluginId;

export type PluginMarkId = MarketplacePluginId | "icloud-drive";

export type PluginKind =
  | "account"
  | "tonic"
  | "builtin"
  | "credential"
  | "coming_soon";

export type PluginCatalogEntry<Id extends string = string> = {
  readonly id: Id;
  readonly label: string;
  readonly detail: string;
  readonly description: string;
};

export type ConnectablePluginEntry = PluginCatalogEntry<
  AccountPluginId | TonicPluginId
> & {
  readonly connectionId: ConnectionId;
  readonly kind: "account" | "tonic";
};

export type BuiltinPluginEntry = PluginCatalogEntry<BuiltinPluginId> & {
  readonly kind: "builtin";
};

export type CredentialPluginEntry = PluginCatalogEntry<CredentialPluginId> & {
  readonly kind: "credential";
};

export type ComingSoonPluginEntry = PluginCatalogEntry<ComingSoonPluginId> & {
  readonly kind: "coming_soon";
};

export type ResolvedPlugin =
  | ConnectablePluginEntry
  | BuiltinPluginEntry
  | CredentialPluginEntry
  | ComingSoonPluginEntry;

export type PluginSectionId =
  | "email"
  | "calendar"
  | "storage"
  | "build"
  | "small-business"
  | "also-available";

export type PluginSection = {
  readonly id: PluginSectionId;
  readonly title: string;
  readonly pluginIds: readonly MarketplacePluginId[];
};

/** OAuth / hosted MCP accounts backed by Vercel Connect. */
export const ACCOUNT_PLUGINS: readonly ConnectablePluginEntry[] = [
  {
    id: "gmail",
    connectionId: "gmail",
    kind: "account",
    label: "Gmail",
    detail: "Read and manage Gmail",
    description:
      "Connect one or more Gmail accounts so Pearl can read inboxes, draft replies, and (with your approval) archive or mark threads read. Sending mail always asks for approval.",
  },
  {
    id: "outlook",
    connectionId: "outlook",
    kind: "account",
    label: "Outlook",
    detail: "Read Outlook mail and create drafts",
    description:
      "Connect Microsoft 365 / Outlook so Pearl can search mail and create drafts. Sending always asks for approval.",
  },
  {
    id: "slack",
    connectionId: "slack",
    kind: "account",
    label: "Slack",
    detail: "Search and summarize workspace messages",
    description:
      "Connect Slack so Pearl can search channels and summarize threads you can access. Posting always asks for approval.",
  },
  {
    id: "resend",
    connectionId: "resend",
    kind: "account",
    label: "Resend",
    detail: "Transactional email, domains, and logs",
    description:
      "Connect Resend so Pearl can inspect domains, audiences, and email delivery status, and (with your approval) send emails or manage contacts.",
  },
  {
    id: "calendar",
    connectionId: "calendar",
    kind: "account",
    label: "Google Calendar",
    detail: "View and manage your calendar",
    description:
      "Check upcoming events, free/busy times, and schedule details from Google Calendar. Creating events always asks for approval.",
  },
  {
    id: "google-contacts",
    connectionId: "google-contacts",
    kind: "account",
    label: "Google Contacts",
    detail: "Search people, emails, and phone numbers",
    description:
      "Connect Google Contacts so Pearl can look up addresses, phone numbers, and contact details when drafting messages or planning meetings.",
  },
  {
    id: "drive",
    connectionId: "drive",
    kind: "account",
    label: "Google Drive",
    detail: "Search and open Drive files",
    description:
      "Search and open files in Google Drive so Pearl can pull context from Docs, Sheets, Slides, and other Drive items you can access.",
  },
  {
    id: "docs",
    connectionId: "docs",
    kind: "account",
    label: "Google Docs",
    detail: "Read, create, and update documents",
    description:
      "Connect Google Docs so Pearl can read document content, draft new documents, and append edits with your approval.",
  },
  {
    id: "sheets",
    connectionId: "sheets",
    kind: "account",
    label: "Google Sheets",
    detail: "Read and update spreadsheets",
    description:
      "Connect Google Sheets so Pearl can inspect spreadsheet values and formulas, and update cells or rows with your approval.",
  },
  {
    id: "slides",
    connectionId: "slides",
    kind: "account",
    label: "Google Slides",
    detail: "Read and create slide decks",
    description:
      "Connect Google Slides so Pearl can read presentation outlines and create new slide decks with your approval.",
  },
  {
    id: "notion",
    connectionId: "notion",
    kind: "account",
    label: "Notion",
    detail: "Search pages, databases, and notes",
    description:
      "Connect your Notion workspace so Pearl can search pages and databases, pull notes into context, and create or update pages with your approval.",
  },
  {
    id: "figma",
    connectionId: "figma",
    kind: "account",
    label: "Figma",
    detail: "Inspect files, components, and comments",
    description:
      "Connect Figma so Pearl can read design files, design tokens, and review comments when building UI or writing specs.",
  },
  {
    id: "docusign",
    connectionId: "docusign",
    kind: "account",
    label: "DocuSign",
    detail: "Track envelopes and agreements",
    description:
      "Connect DocuSign so Pearl can inspect agreement envelopes and signature status, and prepare or send envelopes with your approval.",
  },
  {
    id: "stripe",
    connectionId: "stripe",
    kind: "account",
    label: "Stripe",
    detail: "Customers, payments, and subscriptions",
    description:
      "Connect Stripe so Pearl can inspect customers, invoices, balances, and subscriptions. Mutating actions always ask for approval.",
  },
  {
    id: "brex",
    connectionId: "brex",
    kind: "account",
    label: "Brex",
    detail: "Cards, expenses, and company spend",
    description:
      "Connect Brex so Pearl can inspect accounts, transactions, cards, and budgets. Transfers or card changes always ask for approval.",
  },
  {
    id: "github",
    connectionId: "github",
    kind: "account",
    label: "GitHub",
    detail: "Triage PRs, issues, CI, and publish flows",
    description:
      "Connect GitHub so Pearl can inspect repositories, pull requests, issues, and CI status for your account. Useful for coding tasks, reviews, and shipping work with the Coder agent.",
  },
  {
    id: "vercel",
    connectionId: "vercel",
    kind: "account",
    label: "Vercel",
    detail: "Projects, deployments, and logs",
    description:
      "Link Vercel to inspect projects, deployments, and runtime context for apps you own. Pearl uses this when debugging deploys or shipping with the Coder agent.",
  },
  {
    id: "expo",
    connectionId: "expo",
    kind: "account",
    label: "Expo",
    detail: "Simulators, builds, and projects",
    description:
      "Connect your Expo account so Pearl’s Coder can list your orgs and projects, start cloud iOS simulators, inspect EAS builds and workflows, and (with your approval) run builds or submissions.",
  },
  {
    id: "neon",
    connectionId: "neon",
    kind: "account",
    label: "Neon",
    detail: "Serverless Postgres projects and branches",
    description:
      "Connect your Neon account so Pearl’s Coder can list orgs and projects, inspect schemas, run SQL, and manage branches. Writes and mutating SQL need your approval.",
  },
  {
    id: "betterstack",
    connectionId: "betterstack",
    kind: "account",
    label: "Better Stack",
    detail: "Uptime, incidents, logs, and metrics",
    description:
      "Connect Better Stack so Pearl’s Coder can inspect monitors, incidents, on-call, status pages, and telemetry. Creating or changing monitors and incidents needs your approval.",
  },
  {
    id: "sentry",
    connectionId: "sentry",
    kind: "account",
    label: "Sentry",
    detail: "Errors, issues, traces, and releases",
    description:
      "Connect Sentry so Pearl can inspect error issues, stack traces, releases, and performance regressions across your projects.",
  },
  {
    id: "posthog",
    connectionId: "posthog",
    kind: "account",
    label: "PostHog",
    detail: "Product analytics, funnels, and feature flags",
    description:
      "Connect PostHog so Pearl can inspect insights, dashboards, experiments, error tracking, and feature flags. Creating or modifying flags needs your approval.",
  },
  {
    id: "google-cloud",
    connectionId: "google-cloud",
    kind: "account",
    label: "Google Cloud",
    detail: "Projects, enabled APIs, and Cloud Logging",
    description:
      "Connect Google Cloud so Pearl can list your GCP projects, check enabled services, and read recent Cloud Logging entries.",
  },
] as const;

export const TONIC_PLUGINS: readonly ConnectablePluginEntry[] = [] as const;

export const BUILTIN_PLUGINS: readonly BuiltinPluginEntry[] = [
  {
    id: "browser",
    kind: "builtin",
    label: "Web Browser",
    detail: "Open and navigate sites with Pearl",
    description:
      "Pearl can open a live browser in the shared workspace so you can look at pages together. Use it when a site needs navigation, forms, or visual confirmation beyond a one-shot fetch.",
  },
  {
    id: "search",
    kind: "builtin",
    label: "Web Search",
    detail: "Look up facts and sources on the web",
    description:
      "Quick web lookups for facts, news, and citations. Pearl also has deeper research tools when a single search is not enough; this plugin is always available.",
  },
  {
    id: "openalex",
    kind: "builtin",
    label: "OpenAlex",
    detail: "Search academic papers, citations, and authors",
    description:
      "Built-in access to the open OpenAlex scholarly graph — search peer-reviewed papers, inspect citation counts, and explore authors and institutions without signing in.",
  },
  {
    id: "coder",
    kind: "builtin",
    label: "Coder",
    detail: "Build, PR, deploy, and EAS builds",
    description:
      "A specialized coding agent that can work in a sandbox, open PRs, deploy to Vercel, and kick off Expo/EAS builds on your connected Expo account. Pearl delegates here when you ask to build or ship software.",
  },
  {
    id: "projects",
    kind: "builtin",
    label: "Projects",
    detail: "Long-running workspaces with plans and chats",
    description:
      "Projects group related chats, instructions, and plan documents for work that outlives a single conversation. Open Projects from the drawer to create or continue one.",
  },
  {
    id: "researcher",
    kind: "builtin",
    label: "Researcher",
    detail: "Deep research with cited findings",
    description:
      "A research specialist that runs refined web searches and returns cited findings with confidence levels. Pearl uses it when a draft needs fresh facts beyond what’s already on hand.",
  },
  {
    id: "list-builder",
    kind: "builtin",
    label: "List Builder",
    detail: "Prospecting, markets, and company research",
    description:
      "Sales prospecting, market discovery, lead lists, and cited company deep dives via the List Builder specialist (Exa). Pricing, outreach drafts, and CRM updates stay with Pearl; finished list and company-research packs delegate here.",
  },
  {
    id: "updates",
    kind: "builtin",
    label: "Updates",
    detail: "News, mail, calendar, finance, and X briefs",
    description:
      "A briefing specialist that summarizes news, important mail, calendar, Pearl Finances snapshots when banks are linked, and public X discussion. Pearl delegates catch-me-up and daily-brief asks here.",
  },
  {
    id: "analyst",
    kind: "builtin",
    label: "Data Analyst",
    detail: "Analyze tables, metrics, and trends",
    description:
      "Help interpret tables, metrics, and trends from files or context you provide. Pearl can summarize patterns, check assumptions, and explain what the numbers suggest.",
  },
  {
    id: "designer",
    kind: "builtin",
    label: "Designer",
    detail: "App Store, social, and visual assets",
    description:
      "Finished visual deliverables via the Designer specialist — App Store icons and marketing stills, social posts at named sizes, product shots, vector marks, and print PDFs.",
  },
  {
    id: "schema-designer",
    kind: "builtin",
    label: "Schema Designer",
    detail: "Precise concept definitions for unambiguous language",
    description:
      "Save concept schemas on your account when a term must be unambiguous — software meaning, claims, policies, distinctions. Pearl looks them up when precision matters, and designs new ones through a short interview.",
  },
  {
    id: "plan",
    kind: "builtin",
    label: "Plan",
    detail: "Research and write durable project plans",
    description:
      "Plan mode researches and writes durable plan documents on a project instead of jumping straight into implementation. Switch to Plan in the composer when you want a written approach first.",
  },
  {
    id: "tax",
    kind: "builtin",
    label: "Personal tax and finance",
    detail: "Track money, taxes, and financial context",
    description:
      "Pearl can keep personal finance and tax context in areas and memory when you share it, and help organize questions around spending, filing, and planning. It does not replace a tax professional.",
  },
] as const;

/** Non-OAuth / dynamic-store / Apple-native account plugins. */
export const CREDENTIAL_PLUGINS: readonly CredentialPluginEntry[] = [
  {
    id: "icloud-calendar",
    kind: "credential",
    label: "Apple Calendar",
    detail: "Sync Apple Calendar events from iPhone or iCloud",
    description:
      "Connect your Apple Calendar via on-device iOS sync or an iCloud app-specific password so Pearl can check upcoming events and create new ones with your approval.",
  },
  {
    id: "apple-reminders",
    kind: "credential",
    label: "Apple Reminders",
    detail: "Sync Apple Reminders lists from your iPhone",
    description:
      "Sync Apple Reminders from the Pearl iOS app so Pearl can check due items and create or complete reminders with your approval.",
  },
  {
    id: "icloud-contacts",
    kind: "credential",
    label: "Apple Contacts",
    detail: "Sync Apple Contacts from your iPhone",
    description:
      "Sync Apple Contacts from the Pearl iOS app so Pearl can look up phone numbers, emails, and birthdays when helping you communicate.",
  },
  {
    id: "icloud-mail",
    kind: "credential",
    label: "iCloud Mail",
    detail: "Read and search iCloud Mail via IMAP",
    description:
      "Connect iCloud Mail using your Apple ID and an app-specific password (encrypted at rest). Pearl can search your inbox and send replies with your approval.",
  },
  {
    id: "typefully",
    kind: "credential",
    label: "Typefully",
    detail: "Drafts, social sets, and scheduled posts",
    description:
      "Connect your Typefully API key so Pearl can list drafts, create new post drafts, and schedule posts with your approval.",
  },
  {
    id: "luma",
    kind: "credential",
    label: "Luma",
    detail: "Events, guest lists, and RSVPs",
    description:
      "Connect your Luma API key so Pearl can list upcoming events, inspect guest lists, and create events or send invites with your approval.",
  },
  {
    id: "apple-developer",
    kind: "credential",
    label: "Apple Developer",
    detail: "App Store Connect apps, builds, and TestFlight",
    description:
      "Connect an App Store Connect API key (Issuer ID, Key ID, and .p8 private key) so Pearl can inspect apps, TestFlight builds, and App Store review status.",
  },
  {
    id: "shopify",
    kind: "credential",
    label: "Shopify",
    detail: "Store orders, products, and inventory",
    description:
      "Connect any Shopify store using your store domain and Admin API access token so Pearl can inspect orders, products, customers, and inventory.",
  },
  {
    id: "ticketmaster",
    kind: "credential",
    label: "Ticketmaster",
    detail: "Search live concerts, sports, and theater events",
    description:
      "Connect a Ticketmaster Discovery API key so Pearl can search upcoming concerts, sports, venues, and ticket availability.",
  },
  {
    id: "expo-publish",
    kind: "credential",
    label: "Expo publishing token",
    detail: "Fallback credential for EAS Update",
    description:
      "Connect a limited Expo access token so Pearl can publish an EAS Update from an isolated sandbox when the repository has no Expo workflow.",
  },
  {
    id: "apple-music",
    kind: "credential",
    label: "Apple Music",
    detail: "Search catalog, library playlists, and recommendations",
    description:
      "Connect your Apple Music developer and user tokens so Pearl can search the Apple Music catalog, inspect your playlists, and add songs with your approval.",
  },
] as const;

export const COMING_SOON_PLUGINS: readonly ComingSoonPluginEntry[] = [
  {
    id: "pearl-cloud",
    kind: "coming_soon",
    label: "Pearl Cloud",
    detail: "Pearl-hosted files and shared workspace storage",
    description:
      "Pearl Cloud will hold files and workspace artifacts Pearl creates with you. Connect and storage controls will appear here when the service ships.",
  },
  {
    id: "postgres",
    kind: "coming_soon",
    label: "Postgres",
    detail: "Query and inspect Postgres databases",
    description:
      "A dedicated Postgres connection for schema and query work is coming soon. Pearl can still reason about SQL you paste or attach today.",
  },
  {
    id: "x",
    kind: "coming_soon",
    label: "X",
    detail: "Your timeline, posts, and mentions on X",
    description:
      "Connect your X (Twitter) account here later for your timeline, mentions, and posts. Until then, Pearl’s Updates specialist can search public X discussion via search_x — not your personal feed.",
  },
] as const;

/**
 * Marketplace layout. Order inside each section matches the product list.
 * Built-ins that are not named in Email–Small Business stay under Also available.
 */
export const PLUGIN_SECTIONS: readonly PluginSection[] = [
  {
    id: "email",
    title: "Email & Chat",
    pluginIds: ["gmail", "outlook", "icloud-mail", "slack", "resend"],
  },
  {
    id: "calendar",
    title: "Calendar & Contacts",
    pluginIds: [
      "calendar",
      "icloud-calendar",
      "apple-reminders",
      "google-contacts",
      "icloud-contacts",
      "luma",
    ],
  },
  {
    id: "storage",
    title: "Docs & Storage",
    pluginIds: [
      "drive",
      "docs",
      "sheets",
      "slides",
      "notion",
      "figma",
      "docusign",
      "pearl-cloud",
    ],
  },
  {
    id: "build",
    title: "Developer",
    pluginIds: [
      "github",
      "vercel",
      "neon",
      "expo",
      "expo-publish",
      "betterstack",
      "sentry",
      "posthog",
      "google-cloud",
      "apple-developer",
      "coder",
    ],
  },
  {
    id: "small-business",
    title: "Finance, Commerce & Publishing",
    pluginIds: [
      "stripe",
      "brex",
      "shopify",
      "typefully",
      "ticketmaster",
      "apple-music",
    ],
  },
  {
    id: "also-available",
    title: "Also available",
    pluginIds: [
      "openalex",
      "browser",
      "search",
      "projects",
      "researcher",
      "list-builder",
      "updates",
      "analyst",
      "designer",
      "schema-designer",
      "plan",
      "tax",
      "x",
    ],
  },
] as const;

/** Connection ids that appear in Plugins / Settings account rows. */
export const MARKETPLACE_CONNECTION_IDS: readonly ConnectionId[] = [
  ...ACCOUNT_PLUGINS.map((item) => item.connectionId),
  ...TONIC_PLUGINS.map((item) => item.connectionId),
];

const ALL_MARKETPLACE: readonly ResolvedPlugin[] = [
  ...ACCOUNT_PLUGINS,
  ...TONIC_PLUGINS,
  ...BUILTIN_PLUGINS,
  ...CREDENTIAL_PLUGINS,
  ...COMING_SOON_PLUGINS,
];

export function isMarketplacePluginId(
  value: unknown,
): value is MarketplacePluginId {
  return (
    typeof value === "string" &&
    ALL_MARKETPLACE.some((plugin) => plugin.id === value)
  );
}

export function getPluginById(id: string): ResolvedPlugin | null {
  return ALL_MARKETPLACE.find((plugin) => plugin.id === id) ?? null;
}

export function pluginsForSection(
  section: PluginSection,
): readonly ResolvedPlugin[] {
  return section.pluginIds
    .map((id) => getPluginById(id))
    .filter((plugin): plugin is ResolvedPlugin => plugin != null);
}

export function isConnectablePlugin(
  plugin: ResolvedPlugin,
): plugin is ConnectablePluginEntry {
  return plugin.kind === "account" || plugin.kind === "tonic";
}

export function isCredentialPlugin(
  plugin: ResolvedPlugin,
): plugin is CredentialPluginEntry {
  return plugin.kind === "credential";
}
