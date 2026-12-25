const MISSING_CLIENT =
  "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured";

const MISSING_SERVER =
  "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured";

export const POSTHOG_PROXY_PATH = "/p7k";
export const POSTHOG_UI_HOST = "https://us.posthog.com";
export const POSTHOG_INGEST_HOST = "https://us.i.posthog.com";

export function posthogProjectToken(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() ||
    process.env.POSTHOG_PROJECT_API_KEY?.trim() ||
    undefined
  );
}

export function posthogHost(): string {
  return (
    process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() ||
    process.env.POSTHOG_HOST?.trim() ||
    POSTHOG_INGEST_HOST
  );
}

export function posthogTracesEndpoint(): string {
  const host = posthogHost().replace(/\/$/, "");
  return `${host}/i/v1/traces`;
}

/** PostHog AI Observability OTLP ingest. Do not append `/v1/traces`. */
export function posthogAiTracesEndpoint(): string {
  const host = posthogHost().replace(/\/$/, "");
  return `${host}/i/v0/ai/otel`;
}

/** Client-only: fail loudly in development when the public token is missing. */
export function assertPostHogClientConfigured(): boolean {
  if (posthogProjectToken()) return true;
  if (process.env.NODE_ENV !== "production") {
    throw new Error(MISSING_CLIENT);
  }
  return false;
}

/** Server-only: warn outside production; never throw. */
export function warnIfPostHogServerUnconfigured(): boolean {
  if (posthogProjectToken()) return true;
  if (process.env.NODE_ENV !== "production") {
    console.warn(MISSING_SERVER);
  }
  return false;
}

export function posthogBrowserApiHost(): string {
  if (typeof window === "undefined") return POSTHOG_PROXY_PATH;
  return POSTHOG_PROXY_PATH;
}
