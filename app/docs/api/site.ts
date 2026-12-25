import type * as PageTree from "fumadocs-core/page-tree";
import type { AdvancedIndex } from "fumadocs-core/search/server";
import generatedSpec from "@/lib/api-docs/openapi.generated.json";
import { buildApiNavigation, referenceSearchIndex, scopeApiDocument, type ApiDocument } from "@/lib/api-docs/portal";
import Quickstart, { structuredData as quickstartData } from "./content/quickstart.mdx";
import Authentication, { structuredData as authData } from "./content/authentication.mdx";
import SendChat, { structuredData as sendData } from "./content/send-a-chat-turn.mdx";
import Streaming, { structuredData as streamingData } from "./content/streaming-and-retries.mdx";

export const docsPath = "/docs/api";
export const guides = [
  {
    slug: "",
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
    slug: "send-a-chat-turn",
    title: "Send a chat turn",
    description: "Prepare a conversation, send a message through eve, and save it to Pearl.",
    Content: SendChat,
    structuredData: sendData,
  },
  {
    slug: "streaming-and-retries",
    title: "Streaming and retries",
    description: "Follow reply events, resume from a cursor, and handle conflicts.",
    Content: Streaming,
    structuredData: streamingData,
  },
];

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
    { type: "separator", name: "Start here" },
    ...guides.map(({ slug, title }) => ({ type: "page" as const, name: title, url: urlFor(slug) })),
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
