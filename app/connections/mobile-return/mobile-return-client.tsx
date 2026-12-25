"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

const SAFE_CONNECTION_ID = /^[a-z0-9-]+$/;

function safeReturnPath(rawPath: string | null): string | null {
  if (!rawPath) return null;
  const candidate = rawPath.trim();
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

function resolveMobileReturnUrl(rawId: string | null, rawPath: string | null, rawScheme: string | null): string {
  const scheme = rawScheme === "pearl-dev" ? "pearl-dev" : "pearl";
  const returnPath = safeReturnPath(rawPath);
  if (returnPath) return `${scheme}://${returnPath}`;
  const id = rawId?.trim() ?? "";
  if (id && SAFE_CONNECTION_ID.test(id)) {
    return `${scheme}:///settings/plugins/${encodeURIComponent(id)}`;
  }
  return `${scheme}:///settings/plugins`;
}

export function MobileReturnClient() {
  const searchParams = useSearchParams();
  const deepLink = resolveMobileReturnUrl(
    searchParams.get("id"),
    searchParams.get("returnPath"),
    searchParams.get("scheme"),
  );

  useEffect(() => {
    window.location.replace(deepLink);
  }, [deepLink]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold tracking-tight">
        Returning to Pearl
      </h1>
      <p className="text-sm text-muted-foreground">
        Authorization finished. If Pearl did not reopen automatically, tap below
        to return to the app.
      </p>
      <a
        href={deepLink}
        className="inline-flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background"
      >
        Open Pearl
      </a>
    </main>
  );
}
