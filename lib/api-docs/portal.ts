const methods = ["get", "post", "put", "patch", "delete", "head", "options", "trace"] as const;
type Method = (typeof methods)[number];
type Coverage = "verified" | "vendor-generated" | "inventory-only";
type Operation = {
  summary?: string;
  description?: string;
  tags?: readonly string[];
  "x-pearl-coverage"?: string;
};

export type CatalogEntry = {
  method: Method;
  path: string;
  group: string;
  coverage: Exclude<Coverage, "verified">;
};

export function filterCatalogEntries(entries: CatalogEntry[], query: string) {
  const [first, ...rest] = query.toLowerCase().trim().split(/\s+/);
  const method = methods.find(value => value === first);
  const terms = method ? rest : first ? [first, ...rest] : [];
  return entries.filter(entry => {
    if (method && entry.method !== method) return false;
    const text = `${entry.path} ${entry.group} ${entry.coverage.replaceAll("-", " ")}`.toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

export function partitionApiPaths(paths: Record<string, Partial<Record<Method, Operation>>>) {
  const contracts: Record<string, Partial<Record<Method, Operation>>> = {};
  const reviewed: { method: Method; path: string; operation: Operation }[] = [];
  const catalog: CatalogEntry[] = [];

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
