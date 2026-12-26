import type * as PageTree from "fumadocs-core/page-tree";
import type { AdvancedIndex } from "fumadocs-core/search/server";
import generatedSpec from "@/lib/api-docs/openapi.generated.json";
import { buildApiNavigation, referenceSearchIndex, scopeApiDocument, type ApiDocument } from "@/lib/api-docs/portal";
import Overview, { structuredData as overviewData } from "./content/overview.mdx";
import Quickstart, { structuredData as quickstartData } from "./content/quickstart.mdx";
import Architecture, { structuredData as architectureData } from "./content/architecture.mdx";
import ExternalServices, { structuredData as externalServicesData } from "./content/external-services.mdx";
import AgentConfiguration, { structuredData as agentConfigurationData } from "./content/agent-configuration.mdx";
import Authentication, { structuredData as authData } from "./content/authentication.mdx";
import SendChat, { structuredData as sendData } from "./content/send-a-chat-turn.mdx";
import Streaming, { structuredData as streamingData } from "./content/streaming-and-retries.mdx";
import Rendering, { structuredData as renderingData } from "./content/rendering-stream-events.mdx";
import ThreadList, { structuredData as threadListData } from "./content/thread-list-and-notifications.mdx";
import Workflows, { structuredData as workflowsData } from "./content/workflows.mdx";
import Memory, { structuredData as memoryData } from "./content/memory.mdx";
import ScheduledRoutines, { structuredData as scheduledRoutinesData } from "./content/scheduled-routines.mdx";
import BusinessesGoalsWiki, { structuredData as businessesGoalsWikiData } from "./content/businesses-goals-wiki.mdx";
import Files, { structuredData as filesData } from "./content/files.mdx";
import Finances, { structuredData as financesData } from "./content/finances.mdx";
import CodeMode, { structuredData as codeModeData } from "./content/code-mode.mdx";
import CloudCoding, { structuredData as cloudCodingData } from "./content/cloud-coding.mdx";
import CodeSandboxes, { structuredData as codeSandboxesData } from "./content/code-sandboxes.mdx";
import DesktopLocalCode, { structuredData as desktopLocalCodeData } from "./content/desktop-local-code.mdx";
import Connections, { structuredData as connectionsData } from "./content/connections.mdx";
import BillingAndUsage, { structuredData as billingAndUsageData } from "./content/billing-and-usage.mdx";
import ProfileManagement, { structuredData as profileManagementData } from "./content/profile-management.mdx";

export const docsPath = "/docs/api";
const startHere = [
  {
    slug: "",
    title: "What is Pearl?",
    description: "Pearl is an AI assistant and agentic workspace for self-employed people.",
    Content: Overview,
    structuredData: overviewData,
  },
  {
    slug: "architecture",
    title: "System architecture",
    description: "How the mobile, macOS, and web apps connect to Pearl's API, durable eve workflows, and Postgres.",
    Content: Architecture,
    structuredData: architectureData,
  },
  {
    slug: "external-services",
    title: "External services",
    description: "How model inference, provider webhooks, email, push, and connected tools cross Pearl's hosting boundary.",
    Content: ExternalServices,
    structuredData: externalServicesData,
  },
  {
    slug: "quickstart",
    title: "Quickstart",
    description: "Make your first request and follow a complete Pearl chat turn.",
    Content: Quickstart,
    structuredData: quickstartData,
  },
  {
    slug: "authentication",
    title: "Authentication",
    description: "Use a Pearl browser session or a native bearer token.",
    Content: Authentication,
    structuredData: authData,
  },
  {
    slug: "workflows",
    title: "Workflow guide",
    description: "Find the right guide for workspace features, connections, account settings, and cloud coding.",
    Content: Workflows,
    structuredData: workflowsData,
  },
];

const chatAndAgent = [
  {
    slug: "agent-configuration",
    title: "Agent configuration",
    description: "How Pearl chooses models, exposes tools, and compacts long sessions.",
    Content: AgentConfiguration,
    structuredData: agentConfigurationData,
  },
  {
    slug: "memory",
    title: "Memory and recall",
    description: "How Pearl saves preferences, recalls past conversations, and handles pinning, forgetting, and imports.",
    Content: Memory,
    structuredData: memoryData,
  },
  {
    slug: "send-a-chat-turn",
    title: "Send a chat turn",
    description: "Prepare a conversation, send a message through eve, and save it to Pearl.",
    Content: SendChat,
    structuredData: sendData,
  },
  {
    slug: "streaming-and-retries",
    title: "Streaming and retries",
    description: "Read eve wire records, handle reply and tool events, and resume from a cursor.",
    Content: Streaming,
    structuredData: streamingData,
  },
  {
    slug: "rendering-stream-events",
    title: "Rendering stream events",
    description: "How the Expo chat renders live Markdown, tool timelines, and interactions.",
    Content: Rendering,
    structuredData: renderingData,
  },
  {
    slug: "thread-list-and-notifications",
    title: "Thread list and notifications",
    description: "How presence, live list updates, and Expo push keep threads up to date.",
    Content: ThreadList,
    structuredData: threadListData,
  },
];

const workspace = [
  {
    slug: "scheduled-routines",
    title: "Scheduled work and Routines",
    description: "Set up recurring work and tell scheduled agent runs apart from routine check-ins.",
    Content: ScheduledRoutines,
    structuredData: scheduledRoutinesData,
  },
  {
    slug: "businesses-goals-wiki",
    title: "Businesses, Goals, and Wiki",
    description: "Work with business records, track outcomes, and save reusable workspace knowledge.",
    Content: BusinessesGoalsWiki,
    structuredData: businessesGoalsWikiData,
  },
  {
    slug: "files",
    title: "Files and artifacts",
    description: "Upload attachments, manage project files, and open generated outputs or Drive files.",
    Content: Files,
    structuredData: filesData,
  },
  {
    slug: "finances",
    title: "Finances",
    description: "Connect bank accounts, classify transactions, review books, and plan spending.",
    Content: Finances,
    structuredData: financesData,
  },
];

const code = [
  {
    slug: "code-mode",
    title: "Code mode in eve",
    description: "How a Code turn changes model routing, instructions, tools, and workspace access.",
    Content: CodeMode,
    structuredData: codeModeData,
  },
  {
    slug: "cloud-coding",
    title: "Cloud coding",
    description: "Connect GitHub, attach a repository to a project, and work through a Project Code chat.",
    Content: CloudCoding,
    structuredData: cloudCodingData,
  },
  {
    slug: "code-sandboxes",
    title: "Sandbox lifecycle and upgrades",
    description: "Understand when Pearl opens cloud compute, reuses a workspace, or applies new sandbox settings.",
    Content: CodeSandboxes,
    structuredData: codeSandboxesData,
  },
  {
    slug: "desktop-local-code",
    title: "Local Code on macOS",
    description: "How development builds of Pearl open a local checkout, run coding tools, and store local sessions on your Mac.",
    Content: DesktopLocalCode,
    structuredData: desktopLocalCodeData,
  },
];

const accountAndConnections = [
  {
    slug: "connections",
    title: "Connections",
    description: "Connect providers and manage authorization, selected accounts, and disconnection.",
    Content: Connections,
    structuredData: connectionsData,
  },
  {
    slug: "billing-and-usage",
    title: "Billing and usage",
    description: "Read Pearl plan and usage state, open Stripe checkout or the portal, and handle limits.",
    Content: BillingAndUsage,
    structuredData: billingAndUsageData,
  },
  {
    slug: "profile-management",
    title: "Profile management",
    description: "Manage account identity, agent-facing Profile data, and account lifecycle.",
    Content: ProfileManagement,
    structuredData: profileManagementData,
  },
];

const guideSections = [
  { title: "Start here", pages: startHere },
  { title: "Chat and agent", pages: chatAndAgent },
  { title: "Code", pages: code },
  { title: "Workspace workflows", pages: workspace },
  { title: "Account and connections", pages: accountAndConnections },
];
export const guides = guideSections.flatMap(({ pages }) => pages);

export const reference = {
  slug: "reference",
  title: "API reference",
  description: "Browse Pearl contracts and Better Auth’s generated reference by domain.",
};
export const catalog = {
  slug: "catalog",
  title: "Endpoint catalog",
  description: "Search every registered operation by method, path, or domain.",
};

function urlFor(slug: string) {
  return slug ? `${docsPath}/${slug}` : docsPath;
}

// Do not structurally compare the entire generated JSON with the OpenAPI type.
const spec = generatedSpec as unknown as ApiDocument;
export const referencePath = urlFor(reference.slug);
const navigation = buildApiNavigation(spec.paths, referencePath);
export const referenceSections = navigation.sections;
export const catalogEntries = navigation.entries;

export function getReferenceGroup(slug: string) {
  if (!slug.startsWith(`${reference.slug}/`)) return;
  return navigation.groups.get(slug.slice(reference.slug.length + 1));
}

export function getReferencePayload(group: NonNullable<ReturnType<typeof getReferenceGroup>>) {
  const operations = group.operations.map(({ method, path }) => ({ method, path }));
  return { document: scopeApiDocument(spec, operations), operations };
}

export const docsTree: PageTree.Root = {
  name: "Pearl developer docs",
  children: [
    ...guideSections.flatMap(({ title, pages }) => [
      { type: "separator" as const, name: title },
      ...pages.map(({ slug, title }) => ({ type: "page" as const, name: title, url: urlFor(slug) })),
    ]),
    { type: "separator", name: "Reference" },
    ...[reference, catalog].map(({ slug, title }) => ({ type: "page" as const, name: title, url: urlFor(slug) })),
    ...referenceSections.map(({ title, groups }) => ({
      type: "folder" as const,
      name: title,
      defaultOpen: false,
      children: groups.map(({ slug, title }) => ({ type: "page" as const, name: title, url: `${referencePath}/${slug}` })),
    })),
  ],
};

export function searchIndexes(): AdvancedIndex[] {
  return [
    ...guides.map(({ slug, title, description, structuredData }) => ({
      id: urlFor(slug),
      url: urlFor(slug),
      title,
      description,
      structuredData,
    })),
    {
      id: referencePath,
      url: referencePath,
      title: reference.title,
      description: reference.description,
      structuredData: { headings: [], contents: [] },
    },
    ...referenceSections.flatMap(({ title, groups }) =>
      groups.map(group => referenceSearchIndex(group, referencePath, title))),
    {
      id: urlFor(catalog.slug),
      url: urlFor(catalog.slug),
      title: catalog.title,
      description: catalog.description,
      structuredData: { headings: [], contents: [] },
    },
  ];
}
