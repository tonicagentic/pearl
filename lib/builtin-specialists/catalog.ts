/**
 * Pearl built-in specialists shown on Agents (many chats per slug).
 * Slugs match `agent/subagents/<slug>/` folders with a real agent.ts.
 */

import type { AgentIntegrationId } from "@/lib/custom-agents/integrations";

export type BuiltinSpecialistSlug =
  | "coder"
  | "researcher"
  | "list-builder"
  | "updates"
  | "designer"
  | "mail";

export type BuiltinSpecialistConnectionRole = "required" | "helpful";

export type BuiltinSpecialistConnection = {
  readonly id: AgentIntegrationId;
  readonly role: BuiltinSpecialistConnectionRole;
  /** Short why this connection matters for the specialist. */
  readonly why: string;
};

export type BuiltinSpecialistDef = {
  readonly slug: BuiltinSpecialistSlug;
  readonly label: string;
  /** One-line list copy. */
  readonly description: string;
  /** Longer “what it does” for the settings sheet. */
  readonly about: string;
  /** Accounts this specialist needs or benefits from. */
  readonly connections: readonly BuiltinSpecialistConnection[];
  /** When no OAuth apps are listed — how it works anyway. */
  readonly connectionsNote?: string;
};

export const BUILTIN_SPECIALISTS: readonly BuiltinSpecialistDef[] = [
  {
    slug: "coder",
    label: "Coder",
    description:
      "Implement and ship code in a sandbox — git, draft PRs, deploys, handoff.",
    about:
      "Implements and ships code in a Vercel sandbox on your repos: checkout or create a private repo, follow AGENTS.md, open draft PRs, publish a preview URL, deploy to Vercel, and hand off Expo/Neon/Better Stack work when those accounts are linked.",
    connections: [
      {
        id: "github",
        role: "required",
        why: "Repos, PRs, and git shipping",
      },
      {
        id: "vercel",
        role: "helpful",
        why: "Preview and production deploys",
      },
      {
        id: "expo",
        role: "helpful",
        why: "EAS builds, simulators, and workflows",
      },
      {
        id: "neon",
        role: "helpful",
        why: "Postgres projects, branches, and SQL",
      },
      {
        id: "betterstack",
        role: "helpful",
        why: "Uptime and telemetry after ship",
      },
    ],
  },
  {
    slug: "researcher",
    label: "Researcher",
    description: "Deep research and sourced briefs.",
    about:
      "Researches topics on the open web for facts, statistics, primary sources, and citations. Returns grounded findings and gaps — no account connection required.",
    connections: [],
    connectionsNote: "Uses built-in web search. No account connection required.",
  },
  {
    slug: "list-builder",
    label: "List Builder",
    description:
      "Sales prospecting, market discovery, lead lists, and company research.",
    about:
      "Clarifies offer and ICP, discovers segments, builds scored company lists, and produces cited company deep dives for sales prospecting and market mapping.",
    connections: [],
    connectionsNote:
      "Uses Pearl’s research tools for lists and company digs. No account connection required.",
  },
  {
    slug: "updates",
    label: "Updates",
    description:
      "Catch-me-up briefs — news, mail skim, calendar, finance, public X.",
    about:
      "Produces short catch-me-up briefs across news, mail, calendar, Pearl Finances (when banks are linked), and public X discussion. Inbox triage stays on Mail; deep research on Researcher.",
    connections: [
      {
        id: "gmail",
        role: "helpful",
        why: "Unread and important mail in the brief",
      },
      {
        id: "calendar",
        role: "helpful",
        why: "Upcoming events in the window",
      },
    ],
    connectionsNote:
      "Finance snapshots use Pearl Finances when banks are linked under Money.",
  },
  {
    slug: "designer",
    label: "Designer",
    description:
      "Finished visual assets — App Store, social, product shots, print.",
    about:
      "Creates finished visual deliverables in the session workspace: App Store assets, social sizes, product shots, vector marks, and print-ready PDFs. Art direction can stay in Pearl chat; finished packs run here.",
    connections: [],
    connectionsNote:
      "Uses Pearl image and design tools. No account connection required.",
  },
  {
    slug: "mail",
    label: "Mail",
    description: "Email triage and replies.",
    about:
      "Triages Gmail across connected accounts: summarize unread, cluster noise, propose archive batches, apply rules, and draft replies. One-off thread lookups can stay in Pearl; multi-account cleanup belongs here.",
    connections: [
      {
        id: "gmail",
        role: "required",
        why: "Inbox access across connected accounts",
      },
    ],
  },
] as const;

const SLUG_SET = new Set<string>(BUILTIN_SPECIALISTS.map((row) => row.slug));

export function isBuiltinSpecialistSlug(
  value: string | null | undefined,
): value is BuiltinSpecialistSlug {
  return typeof value === "string" && SLUG_SET.has(value);
}

export function builtinSpecialistBySlug(
  slug: string | null | undefined,
): BuiltinSpecialistDef | null {
  if (!isBuiltinSpecialistSlug(slug)) return null;
  return BUILTIN_SPECIALISTS.find((row) => row.slug === slug) ?? null;
}
