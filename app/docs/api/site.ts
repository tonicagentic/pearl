import type * as PageTree from "fumadocs-core/page-tree";
import type { AdvancedIndex } from "fumadocs-core/search/server";
import spec from "@/lib/api-docs/openapi.generated.json";
import { partitionApiPaths } from "@/lib/api-docs/portal";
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
  description: "Reviewed Pearl operations, with request and response schemas.",
};
export const catalog = {
  slug: "catalog",
  title: "Endpoint catalog",
  description: "Browse the remaining registered operations by method and path.",
};

function urlFor(slug: string) {
  return slug ? `${docsPath}/${slug}` : docsPath;
}

export const docsTree: PageTree.Root = {
  name: "Pearl developer docs",
  children: [
    { type: "separator", name: "Start here" },
    ...guides.map(({ slug, title }) => ({ type: "page" as const, name: title, url: urlFor(slug) })),
    { type: "separator", name: "Reference" },
    ...[reference, catalog].map(({ slug, title }) => ({ type: "page" as const, name: title, url: urlFor(slug) })),
  ],
};

const api = partitionApiPaths(spec.paths);
export const catalogEntries = api.catalog;
export const reviewedOperations = api.reviewed.map(({ method, path }) => ({ method, path }));
export const reviewedSpec = {
  openapi: spec.openapi,
  info: { title: spec.info.title, version: spec.info.version },
  servers: spec.servers,
  components: spec.components,
  paths: api.contracts,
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
      id: urlFor(reference.slug),
      url: urlFor(reference.slug),
      title: reference.title,
      description: reference.description,
      structuredData: {
        headings: [],
        contents: api.reviewed.map(({ method, path, operation }) => ({
          heading: undefined,
          content: [method.toUpperCase(), path, operation.summary, operation.description].filter(Boolean).join(" "),
        })),
      },
    },
    {
      id: urlFor(catalog.slug),
      url: urlFor(catalog.slug),
      title: catalog.title,
      description: catalog.description,
      structuredData: { headings: [], contents: [] },
    },
  ];
}
