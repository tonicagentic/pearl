"use client";

import { useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import posthog from "posthog-js";

const SAFE_CONNECTION_ID = /^[a-z0-9-]+$/;

function safeReturnPath(value: string | null): string | null {
  if (!value) return null;
  const candidate = value.trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return null;
  if (/[\\\r\n]/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate, "https://pearl.local");
    if (parsed.origin !== "https://pearl.local") return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function buildDestination(params: URLSearchParams): string {
  const connected = params.get("connected")?.trim() ?? "";
  const returnPath = safeReturnPath(params.get("returnPath"));
  const base = returnPath ?? "/settings/connections";
  const url = new URL(base, "https://pearl.local");
  if (connected && SAFE_CONNECTION_ID.test(connected)) {
    url.searchParams.set("oauthConnected", connected);
    url.searchParams.set("oauthResume", "1");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function ConnectionReturnClient() {
  const searchParams = useSearchParams();
  const destination = useMemo(
    () => buildDestination(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  useEffect(() => {
    const connected = searchParams.get("connected")?.trim() ?? "";
    if (connected && SAFE_CONNECTION_ID.test(connected)) {
      posthog.capture("connection_completed", { connection: connected });
    } else if (searchParams.get("error")) {
      posthog.capture("connection_failed");
    }
    window.location.replace(destination);
  }, [destination, searchParams]);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-xl border bg-card p-6">
        <h1 className="text-lg font-semibold">Return to Pearl</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Authorization finished. If Pearl did not route automatically, continue
          below.
        </p>
        <Link
          className="mt-4 inline-flex min-h-11 items-center text-sm underline underline-offset-2"
          href={destination}
        >
          Continue
        </Link>
      </div>
    </div>
  );
}
