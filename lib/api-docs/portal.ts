import type { AdvancedIndex } from "fumadocs-core/search/server";
import type { Document, OperationItem, PathItemObject } from "fumadocs-openapi";

const methods = ["get", "post", "put", "patch", "delete", "head", "options", "trace"] as const;
type Method = (typeof methods)[number];
type Coverage = "verified" | "vendor-generated" | "inventory-only";
type Operation = {
  summary?: string;
  description?: string;
  tags?: readonly string[];
  "x-pearl-coverage"?: string;
};

type ApiPaths = Record<string, Partial<Record<Method, Operation>>>;

export type CatalogEntry<C extends Coverage = Coverage> = {
  method: Method;
  path: string;
  group: string;
  coverage: C;
  summary?: string;
  href?: string;
};

export function filterCatalogEntries(entries: CatalogEntry[], query: string) {
  const [first, ...rest] = query.toLowerCase().trim().split(/\s+/);
  const method = methods.find(value => value === first);
  const terms = method ? rest : first ? [first, ...rest] : [];
  return entries.filter(entry => {
    if (method && entry.method !== method) return false;
    const text = [entry.path, entry.group, entry.summary, coverageLabels[entry.coverage], entry.coverage.replaceAll("-", " ")]
      .join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

export function partitionApiPaths(paths: ApiPaths) {
  const contracts: ApiPaths = {};
  const reviewed: { method: Method; path: string; operation: Operation }[] = [];
  const catalog: CatalogEntry<Exclude<Coverage, "verified">>[] = [];

  for (const [path, item] of Object.entries(paths)) {
    for (const method of methods) {
      const operation = item[method];
      if (!operation) continue;
      const coverage = operation["x-pearl-coverage"];
      if (coverage === "verified") {
        (contracts[path] ??= {})[method] = operation;
        reviewed.push({ method, path, operation });
      } else {
        catalog.push({
          path,
          method,
          group: operation.tags?.[0]?.replace(/ · inventory only$/, "") ?? "Other",
          coverage: coverage === "vendor-generated" ? coverage : "inventory-only",
        });
      }
    }
  }

  return { contracts, reviewed, catalog };
}

export const coverageLabels: Record<Coverage, string> = {
  verified: "Pearl contract",
  "vendor-generated": "Better Auth · vendor-generated",
  "inventory-only": "Inventory only",
};

export type ApiDocument = Omit<Document, "info" | "paths"> & {
  info: NonNullable<Document["info"]>;
  paths: Record<string, PathItemObject>;
};
type ReferenceOperation = { method: Method; path: string; operation: Operation };
type ReferenceGroup = {
  slug: string;
  title: string;
  operations: ReferenceOperation[];
  vendor: boolean;
};
type GroupRule = readonly [slug: string, title: string, tags: readonly string[], paths?: RegExp];

const referenceSections: { title: string; groups: readonly GroupRule[] }[] = [
  {
    title: "Pearl clients",
    groups: [
      ["chat", "Chat and transcripts", ["chat · pearl app", "chats"], /^(?!.*\/code-files$)/],
      ["chat-legacy", "Legacy quick chat", ["chat · legacy clients"]],
      ["pearl-auth", "Pearl sign-in and onboarding", ["auth", "password-auth", "onboarding", "bootstrap"]],
      ["account", "Account and profile", ["account", "profile"]],
      ["billing", "Billing and usage", ["billing", "usage"]],
      ["mobile", "Native sync, push, and voice", ["apple sync", "mobile push", "live voice · native app", "speech"]],
      ["feed", "Feed and activity", ["activity", "attention", "feed", "workspace search"]],
      ["browser-sessions", "Browser sessions", ["browser sessions"]],
    ],
  },
  {
    title: "Workspace",
    groups: [
      ["projects", "Projects, labels, and links", ["projects", "project labels"], /^\/api\/(?:project-labels(?:\/|$)|projects(?:\/\{id\}(?:\/(?:labels|links)(?:\/.*)?)?)?$)/],
      ["project-files", "Project files and artifacts", ["projects"], /\/(?:files|artifacts)(?:\/|$)/],
      ["project-tracking", "Project goals, notes, pins, and updates", ["projects"], /\/(?:goals|notes|pins|updates)(?:\/|$)/],
      ["project-code", "Project code and repositories", ["projects", "chats", "repositories"]],
      ["files", "Files and artifacts", ["artifacts", "attachments", "file chat", "file folders", "google drive"]],
      ["notes-and-wiki", "Notes and wiki", ["notes", "wiki"]],
      ["goals-and-work", "Goals, responsibilities, and updates", ["goals", "responsibilities", "updates", "issues"]],
      ["lists-and-reminders", "Lists, routines, and reminders", ["lists", "reminders", "routines", "quotes"]],
      ["workbench", "Workbench", ["workbench"]],
    ],
  },
  {
    title: "Agents and integrations",
    groups: [
      ["custom-agents", "Custom agents", ["custom agents"]],
      ["agent-directory", "Agent discovery and capabilities", ["agent templates", "built-in specialists", "connected agents", "directory", "capabilities"]],
      ["agent-settings", "Agent settings and memory", ["coder settings", "sandbox settings", "diagnostics settings", "skills", "memory"]],
      ["integrations", "Connections and integration catalogs", ["connection settings", "integration catalogs"]],
      ["connected-accounts", "Connected calendars, mailboxes, and Google accounts", ["calendar accounts", "mailboxes", "google accounts"]],
      ["automations", "Pearl automations", ["automations · pearl app"]],
    ],
  },
  {
    title: "Body and lifestyle",
    groups: [
      ["nutrition", "Nutrition and meals", ["body"], /^\/api\/body\/(?:days|foods|meal-logs|meal-plan|targets)(?:\/|$)/],
      ["training", "Training and weigh-ins", ["body"]],
      ["lifestyle", "Lifestyle, trips, and coaching", ["lifestyle", "places", "trips", "coach"]],
    ],
  },
  {
    title: "Finance and tax",
    groups: [
      ["businesses", "Businesses", ["businesses"]],
      ["bank-accounts", "Bank accounts and reconciliation", ["accounts and reconciliation", "plaid"], /^(?!.*\/webhook$)/],
      ["accounting", "Transactions, bills, and chart of accounts", ["transactions", "bills", "chart of accounts"]],
      ["finance-rules", "Bank rules and classification", ["finances"], /\/(?:automation|bank-rules|run-classify)(?:\/|$)/],
      ["finance-plans", "Budgets and financial planning", ["financial planning", "finances"], /\/(?:future|money-goals|budget|plan-summary|spend-summary)(?:\/|$)/],
      ["finance-records", "Contacts, merchants, and offline finance", ["finances"]],
      ["finance-reports", "Financial reports and health expenses", ["financial reports", "health expenses"]],
      ["tax-inputs", "Tax inputs and profile", ["tax · inputs", "tax · profile"]],
      ["tax-documents", "Tax documents and forms", ["tax · documents", "tax · forms"]],
      ["tax-planning", "Tax payments and planning", ["tax · payments", "tax · planning"]],
    ],
  },
  {
    title: "eve and platform operations",
    groups: [
      ["eve-sessions", "eve session clients", ["eve · session clients"]],
      ["eve-operators", "eve operators", ["eve · operators"]],
      ["platform-discovery", "Health, discovery, and public web routes", ["health", "platform discovery", "public web routes"]],
      ["scheduled-jobs", "Scheduled jobs", ["scheduled jobs"]],
      ["provider-callbacks", "Provider callbacks", ["provider callbacks"]],
      ["plaid-callbacks", "Plaid callbacks", ["plaid"], /\/webhook$/],
      ["eve-callbacks", "eve provider and framework callbacks", ["eve · provider and framework callbacks"]],
    ],
  },
  {
    title: "Internal and development",
    groups: [
      ["chat-internal", "Internal chat collaboration and diagnostics", ["chat collaboration · internal", "chat diagnostics · internal"]],
      ["eve-internal", "Internal eve framework and eval routes", ["eve · framework internal", "eve · eval internal"]],
      ["internal-services", "Internal services", ["internal service"]],
      ["build-watch", "Build watchers", ["watch"]],
      ["local-test", "Local and test-only routes", ["local / test only"]],
    ],
  },
];

const vendorSection = "Better Auth · vendor-generated";
const vendorRules: GroupRule[] = [
  ["better-auth-sign-in", "Better Auth: sign-in and verification", [], /^\/api\/auth\/(?:sign-in|sign-up|sign-out|request-password-reset|reset-password|send-verification-email|verify-email|verify-password)(?:\/|$)/],
  ["better-auth-sessions", "Better Auth: sessions and tokens", [], /^\/api\/auth\/(?:get-access-token|get-session|list-sessions|refresh-token|revoke-other-sessions|revoke-session|revoke-sessions|update-session)$/],
  ["better-auth-accounts", "Better Auth: accounts and management", []],
];

export const maxReferenceOperations = 20;

function groupLabel(operation: Operation) {
  return operation.tags?.[0]?.replace(/ · inventory only$/, "") ?? "Other";
}

function referenceSlug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function operationAnchor(method: OperationItem["method"], path: string) {
  const route = path.replace(/[^a-zA-Z0-9-]/gu, char => char === "/" ? "." : `_${char.codePointAt(0)!.toString(16)}_`);
  return `op-${method}${route}`;
}

export function buildApiNavigation(paths: ApiPaths, basePath: string) {
  const entries: CatalogEntry[] = [];
  const bins = new Map<string, ReferenceGroup>();
  const fallbackSlugs = new Map<string, string>();
  const sectionOrder = [...referenceSections.map(section => section.title), vendorSection, "Other API domains"];
  const sections = new Map(sectionOrder.map(title => [title, new Set<string>()]));
  for (const section of referenceSections) {
    for (const [slug] of section.groups) sections.get(section.title)!.add(slug);
  }
  for (const [slug] of vendorRules) sections.get(vendorSection)!.add(slug);

  for (const [path, item] of Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))) {
    for (const method of methods) {
      const operation = item[method];
      if (!operation) continue;
      const label = groupLabel(operation);
      const tag = label.toLowerCase();
      const coverage = operation["x-pearl-coverage"];
      const vendor = coverage === "vendor-generated";
      if (coverage !== "verified" && !vendor) {
        entries.push({ method, path, group: label, summary: operation.summary, coverage: "inventory-only" });
        continue;
      }

      const section = referenceSections.find(section => section.groups.some(rule => rule[2].includes(tag) && (!rule[3] || rule[3].test(path))));
      const rule = vendor
        ? vendorRules.find(rule => !rule[3] || rule[3].test(path))
        : section?.groups.find(rule => rule[2].includes(tag) && (!rule[3] || rule[3].test(path)));
      const sectionTitle = vendor ? vendorSection : section?.title ??
        (/\binternal\b|\blocal\b|\bdev\b|\btest only\b/.test(tag) ? "Internal and development" :
          /\bproviders?\b|\bcallbacks?\b|\boperators?\b/.test(tag) ? "eve and platform operations" : "Other API domains");
      let slug = rule?.[0] ?? fallbackSlugs.get(tag);
      if (!slug) {
        const base = `tag-${referenceSlug(label) || "other"}`;
        slug = base;
        for (let suffix = 2; bins.has(slug); suffix++) slug = `${base}-${suffix}`;
        fallbackSlugs.set(tag, slug);
      }
      const title = rule?.[1] ?? label;
      const bin = bins.get(slug) ?? { slug, title, operations: [], vendor };
      bins.set(slug, bin);
      bin.operations.push({ method, path, operation });
      sections.get(sectionTitle)!.add(slug);
    }
  }

  const groups = new Map<string, ReferenceGroup>();
  const reference = [...sections].flatMap(([title, slugs]) => {
    const sectionGroups = [...slugs].flatMap(slug => {
      const bin = bins.get(slug);
      if (!bin) return [];
      const pages: ReferenceGroup[] = [];
      for (let offset = 0; offset < bin.operations.length; offset += maxReferenceOperations) {
        const page = offset / maxReferenceOperations + 1;
        let pageSlug = page === 1 ? slug : `${slug}-${page}`;
        if (page > 1) {
          while (bins.has(pageSlug) || groups.has(pageSlug)) pageSlug += "-page";
        }
        const group = {
          ...bin,
          slug: pageSlug,
          title: page === 1 ? bin.title : `${bin.title} (${page})`,
          operations: bin.operations.slice(offset, offset + maxReferenceOperations),
        };
        pages.push(group);
        groups.set(group.slug, group);
        for (const { method, path, operation } of group.operations) {
          entries.push({
            method, path,
            group: group.title,
            summary: operation.summary,
            coverage: group.vendor ? "vendor-generated" : "verified",
            href: `${basePath}/${group.slug}#${operationAnchor(method, path)}`,
          });
        }
      }
      return pages;
    });
    return sectionGroups.length ? [{ title, groups: sectionGroups }] : [];
  });
  return { entries, groups, sections: reference };
}

export function referenceSearchIndex(group: ReferenceGroup, basePath: string, section: string): AdvancedIndex {
  const url = `${basePath}/${group.slug}`;
  return {
    id: url,
    url,
    title: group.title,
    breadcrumbs: ["API reference", section],
    structuredData: {
      headings: group.operations.map(({ method, path }) => ({
        id: operationAnchor(method, path),
        content: `${method.toUpperCase()} ${path}`,
      })),
      contents: group.operations.flatMap(({ method, path, operation }) => {
        const content = [operation.summary, operation.description].filter(Boolean).join(" ");
        return content ? [{ heading: operationAnchor(method, path), content }] : [];
      }),
    },
  };
}

function pointerValue(root: unknown, tokens: string[]): unknown {
  let node = root;
  for (const key of tokens) {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/** Project the contract and its transitive local reference/security context. */
export function scopeApiDocument(spec: ApiDocument, operations: readonly OperationItem[]): Document {
  const paths: ApiDocument["paths"] = {};
  for (const { method, path } of operations) {
    const original = spec.paths[path];
    if (!paths[path]) {
      const item = { ...original };
      for (const key of methods) delete item[key];
      paths[path] = item;
    }
    paths[path][method] = original[method];
  }
  const { openapi, info, servers, security } = spec;
  const scoped = {
    openapi,
    info: { title: info.title, version: info.version },
    servers,
    paths,
    ...(security ? { security } : {}),
  };
  const components = new Map<string, Map<string, unknown>>();
  const dependencies = new Map<string, { key: string; value?: unknown }>();
  const dependencyField = "x-pearl-reference-dependencies";

  function includeComponent(kind: string, name: string) {
    const value = pointerValue(spec.components, [kind, name]);
    if (value === undefined) return;
    const bucket = components.get(kind) ?? new Map<string, unknown>();
    components.set(kind, bucket);
    if (bucket.has(name)) return;
    bucket.set(name, undefined); // A referenced schema may point back to itself.
    bucket.set(name, visit(value));
  }

  function includeRef(ref: string) {
    if (!ref.startsWith("#/")) return ref;
    const tokens = decodeURIComponent(ref.slice(2)).split("/").map(token => token.replaceAll("~1", "/").replaceAll("~0", "~"));
    if (tokens[0] === "components" && tokens.length >= 3) {
      includeComponent(tokens[1], tokens[2]);
    } else if (pointerValue(scoped, tokens) === undefined) {
      const target = pointerValue(spec, tokens);
      if (target === undefined) return ref;
      // An inline schema can point into an operation on another page. Keep
      // that target resolvable without publishing the other path or method.
      const existing = dependencies.get(ref);
      if (existing) return `#/${dependencyField}/${existing.key}`;
      const dependency: { key: string; value?: unknown } = { key: `ref-${dependencies.size + 1}` };
      dependencies.set(ref, dependency);
      dependency.value = visit(target);
      return `#/${dependencyField}/${dependency.key}`;
    }
    return ref;
  }

  function visit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => {
      if (key === "$ref" && typeof child === "string") return [key, includeRef(child)];
      if (key === "security" && Array.isArray(child)) {
        for (const requirement of child) {
          if (!requirement || typeof requirement !== "object") continue;
          for (const name of Object.keys(requirement)) includeComponent("securitySchemes", name);
        }
      }
      return [key, visit(child)];
    }));
  }

  return {
    ...visit(scoped) as Document,
    ...(components.size ? { components: Object.fromEntries([...components].map(([kind, bucket]) => [kind, Object.fromEntries(bucket)])) } : {}),
    ...(dependencies.size ? { [dependencyField]: Object.fromEntries([...dependencies.values()].map(({ key, value }) => [key, value])) } : {}),
  };
}
