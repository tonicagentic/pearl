"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "pearl.demo-viewing.v1";

type DemoProfile = {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
  readonly primaryResidence: string;
  readonly tier: "hero" | "core";
};

type DemoViewingState = {
  readonly profile: DemoProfile;
  readonly returnToken: string;
  readonly expiresAt: string;
};

function readViewingState(): DemoViewingState | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "null",
    ) as DemoViewingState | null;
    if (
      !parsed?.returnToken ||
      !parsed.profile?.id ||
      new Date(parsed.expiresAt).getTime() <= Date.now()
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

async function responseError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string;
      error?: { message?: string };
    };
    return body.message ?? body.error?.message ?? "The request failed.";
  } catch {
    return "The request failed.";
  }
}

export function DemoProfileSwitcher() {
  const [profiles, setProfiles] = useState<readonly DemoProfile[]>([]);
  const [viewing, setViewing] = useState<DemoViewingState | null>(null);
  const [query, setQuery] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const active = readViewingState();
    setViewing(active);
    if (active) return;
    void fetch("/api/auth/demo-profiles", {
      credentials: "include",
      cache: "no-store",
    }).then(async (response) => {
      if (response.status === 403 || response.status === 404) return;
      if (!response.ok) throw new Error(await responseError(response));
      const body = (await response.json()) as {
        profiles?: readonly DemoProfile[];
      };
      setProfiles(body.profiles ?? []);
    }).catch((cause) => {
      setError(cause instanceof Error ? cause.message : "Could not load demo profiles.");
    });
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return profiles;
    return profiles.filter((profile) =>
      [
        profile.displayName,
        profile.role,
        profile.primaryResidence,
        profile.tier,
      ].some((value) => value.toLowerCase().includes(needle)),
    );
  }, [profiles, query]);

  if (viewing) {
    return (
      <DemoSection>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              Viewing {viewing.profile.displayName}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {viewing.profile.role} · {viewing.profile.primaryResidence}
            </p>
          </div>
          <Button
          disabled={loadingId === "return"}
          onClick={() => {
            setError(null);
            setLoadingId("return");
            void fetch("/api/auth/demo-profiles/return", {
              method: "POST",
              credentials: "include",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ returnToken: viewing.returnToken }),
            }).then(async (response) => {
              if (!response.ok) throw new Error(await responseError(response));
              window.localStorage.removeItem(STORAGE_KEY);
              window.location.assign("/");
            }).catch((cause) => {
              setLoadingId(null);
              setError(cause instanceof Error ? cause.message : "Could not return.");
            });
          }}
          size="sm"
          type="button"
          variant="outline"
          >
            {loadingId === "return" ? "Returning…" : "Return to my account"}
          </Button>
        </div>
        {error ? <p className="px-4 pb-3 text-xs text-destructive">{error}</p> : null}
      </DemoSection>
    );
  }

  if (profiles.length === 0 && !error) return null;

  return (
    <DemoSection>
      <div className="space-y-3 px-4 py-3">
      <div>
        <p className="text-sm font-medium">Demo profiles</p>
        <p className="text-xs text-muted-foreground">
          Switch into a seeded account for a live demo.
        </p>
      </div>
      <input
        aria-label="Search demo profiles"
        className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search name, role, or city"
        type="search"
        value={query}
      />
      <div className="max-h-72 overflow-y-auto rounded-md border">
        {filtered.map((profile) => (
          <button
            className={cn(
              "flex w-full items-center justify-between gap-3 border-b px-3 py-2.5 text-left last:border-b-0 hover:bg-muted/50",
              loadingId && "pointer-events-none opacity-60",
            )}
            key={profile.id}
            onClick={() => {
              setError(null);
              setLoadingId(profile.id);
              void fetch("/api/auth/demo-profiles/switch", {
                method: "POST",
                credentials: "include",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ profileId: profile.id }),
              }).then(async (response) => {
                if (!response.ok) throw new Error(await responseError(response));
                const body = (await response.json()) as {
                  profile: DemoProfile;
                  returnToken: string;
                  expiresAt: string;
                };
                window.localStorage.setItem(
                  STORAGE_KEY,
                  JSON.stringify({
                    profile: body.profile,
                    returnToken: body.returnToken,
                    expiresAt: body.expiresAt,
                  } satisfies DemoViewingState),
                );
                window.location.assign("/");
              }).catch((cause) => {
                setLoadingId(null);
                setError(cause instanceof Error ? cause.message : "Could not switch.");
              });
            }}
            type="button"
          >
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">
                {profile.displayName}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {profile.role} · {profile.primaryResidence}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase text-muted-foreground">
              {loadingId === profile.id ? "Switching…" : profile.tier}
            </span>
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <p className="text-xs text-muted-foreground">No profiles match.</p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </DemoSection>
  );
}

function DemoSection({ children }: { readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-xs font-medium text-muted-foreground">Demo</h2>
      <div className="overflow-hidden rounded-lg border bg-card">{children}</div>
    </section>
  );
}

export function DemoViewingBanner() {
  const [viewing, setViewing] = useState<DemoViewingState | null>(null);
  const [returning, setReturning] = useState(false);

  useEffect(() => setViewing(readViewingState()), []);
  if (!viewing) return null;

  return (
    <div className="fixed inset-x-0 top-0 z-[100] flex h-9 items-center justify-center gap-3 border-b bg-amber-50 px-3 text-xs text-amber-950 shadow-sm dark:bg-amber-950 dark:text-amber-50">
      <span className="truncate">
        Viewing <strong>{viewing.profile.displayName}</strong>
      </span>
      <button
        className="shrink-0 underline underline-offset-2 disabled:opacity-50"
        disabled={returning}
        onClick={() => {
          setReturning(true);
          void fetch("/api/auth/demo-profiles/return", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ returnToken: viewing.returnToken }),
          }).then((response) => {
            if (!response.ok) throw new Error("Return failed");
            window.localStorage.removeItem(STORAGE_KEY);
            window.location.assign("/");
          }).catch(() => setReturning(false));
        }}
        type="button"
      >
        {returning ? "Returning…" : "Return to my account"}
      </button>
    </div>
  );
}
