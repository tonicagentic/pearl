import { PlaidClient, PlaidEnvironment } from "plaid";

export type PlaidEnvName = "sandbox" | "development" | "production";

function stripEnvQuotes(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
}

export function plaidConfigured() {
  return Boolean(
    stripEnvQuotes(process.env.PLAID_CLIENT_ID) &&
      stripEnvQuotes(process.env.PLAID_SECRET),
  );
}

export function getPlaidEnv(): PlaidEnvName {
  const raw = stripEnvQuotes(process.env.PLAID_ENV || "sandbox").toLowerCase();
  if (raw === "production" || raw === "development" || raw === "sandbox") return raw;
  return "sandbox";
}

function environmentUrl(env: PlaidEnvName) {
  // Newer SDK only ships Sandbox + Production constants; Development still uses its host.
  if (env === "production") return PlaidEnvironment.Production;
  if (env === "development") return "https://development.plaid.com";
  return PlaidEnvironment.Sandbox;
}

export function getPlaidClient() {
  if (!plaidConfigured()) {
    throw new Error("Plaid is not configured. Set PLAID_CLIENT_ID and PLAID_SECRET.");
  }
  return new PlaidClient({
    clientId: stripEnvQuotes(process.env.PLAID_CLIENT_ID),
    secret: stripEnvQuotes(process.env.PLAID_SECRET),
    environment: environmentUrl(getPlaidEnv()),
  });
}

/**
 * Start with transactions for easiest product approval.
 * Set PLAID_PRODUCTS=transactions,investments,liabilities when those are enabled on your Plaid team.
 */
export function getPlaidProducts(): string[] {
  const raw = process.env.PLAID_PRODUCTS?.trim();
  if (raw) {
    // Handle accidental JSON array syntax (e.g. '["transactions"]') or
    // literal surrounding quotes pasted into an env dashboard (e.g. '"transactions"').
    if (raw.startsWith("[") && raw.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const items = parsed
            .filter((item): item is string => typeof item === "string")
            .map((p) => stripEnvQuotes(p).toLowerCase())
            .filter(Boolean);
          if (items.length > 0) return items;
        }
      } catch {
        // Fall through to comma-separated parsing.
      }
    }
    const items = raw
      .replace(/^\[|\]$/g, "")
      .split(",")
      .map((p) => stripEnvQuotes(p).toLowerCase())
      .filter(Boolean);
    if (items.length > 0) return items;
  }
  return ["transactions"];
}

export const PLAID_COUNTRY_CODES = ["US"] as const;

export function getPlaidRedirectUri(): string | null {
  const explicit = stripEnvQuotes(process.env.PLAID_REDIRECT_URI);
  return explicit || null;
}
