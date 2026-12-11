import { QueryClient } from "@tanstack/react-query";

import { hydrateDomainQueries, queryKeys } from "@/src/query-client";

describe("hydrateDomainQueries", () => {
  it("does not overwrite fresher network data with a slower disk snapshot", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity } },
    });
    const networkProjects = [{ id: "p-fresh", name: "Fresh" }];
    client.setQueryData(queryKeys.projects, networkProjects);

    let resolveDisk: ((value: unknown) => void) | null = null;
    const diskPromise = new Promise((resolve) => {
      resolveDisk = resolve;
    });

    const hydration = hydrateDomainQueries(client, "account:a@example.com", {
      readSnapshot: (async (_account, kind) => {
        if (kind === "projects") {
          return diskPromise as never;
        }
        return {
          version: 1,
          fetchedAt: "2026-01-01T00:00:00.000Z",
          items: [{ id: "g-disk", title: "Disk goal" }],
        } as never;
      }) as never,
    });

    resolveDisk!({
      version: 1,
      fetchedAt: "2025-12-01T00:00:00.000Z",
      items: [{ id: "p-stale", name: "Stale" }],
    });

    await hydration;

    expect(client.getQueryData(queryKeys.projects)).toEqual(networkProjects);
    expect(client.getQueryData(queryKeys.goals)).toEqual([
      { id: "g-disk", title: "Disk goal" },
    ]);
  });

  it("aborts cleanly when cancelled during an account switch", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity } },
    });
    let cancelled = false;
    let resolveDisk: ((value: unknown) => void) | null = null;
    const diskPromise = new Promise((resolve) => {
      resolveDisk = resolve;
    });

    const hydration = hydrateDomainQueries(client, "account:a@example.com", {
      isCancelled: () => cancelled,
      readSnapshot: (async () => diskPromise as never) as never,
    });

    // Simulate switching to account B before account A's disk read resolves.
    cancelled = true;
    resolveDisk!({
      version: 1,
      fetchedAt: "2026-01-01T00:00:00.000Z",
      items: [{ id: "p-account-a", name: "Account A" }],
    });

    await hydration;

    expect(client.getQueryData(queryKeys.projects)).toBeUndefined();
    expect(client.getQueryData(queryKeys.goals)).toBeUndefined();
  });
});
