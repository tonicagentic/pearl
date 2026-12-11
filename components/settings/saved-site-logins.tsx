"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

type Site = {
  readonly id: string;
  readonly domain: string;
  readonly label: string;
  readonly lastUsedAt: string;
};

export function SavedSiteLogins() {
  const [sites, setSites] = useState<readonly Site[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/browser/site-sessions", {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not load saved site logins.");
      const data = (await res.json()) as { sites?: Site[] };
      setSites(data.sites ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const revoke = useCallback(async (id: string) => {
    await fetch(`/api/browser/site-sessions/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    setSites((prev) => prev.filter((s) => s.id !== id));
  }, []);

  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Saved site logins</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Encrypted browser sessions for Handoff. Pearl never shows cookies or
            passwords.
          </p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : sites.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No saved logins yet. Take over in the live browser, sign in, then tap
          Save login session.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sites.map((site) => (
            <li
              key={site.id}
              className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{site.label}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {site.domain}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void revoke(site.id)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
