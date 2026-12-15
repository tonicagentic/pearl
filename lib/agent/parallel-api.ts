import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Typed client for Parallel for Personal Agents APIs (`https://api.parallel.ai`).
 *
 * Provision `PARALLEL_API_KEY` (and optional `PARALLEL_WEBHOOK_SECRET` for
 * proactive Monitors) via the Vercel Marketplace Parallel integration, then
 * pull only those keys into `.env.local`.
 *
 * General `web_search` is separate: eve uses Exa via AI Gateway.
 */

const PARALLEL_API_BASE =
  process.env.PARALLEL_API_BASE_URL?.trim().replace(/\/+$/, "") ||
  "https://api.parallel.ai";

const DEFAULT_TIMEOUT_MS = 18_000;

export function parallelApiKey(): string | null {
  return process.env.PARALLEL_API_KEY?.trim() || null;
}

export function isParallelApiConfigured(): boolean {
  return Boolean(parallelApiKey());
}

export class ParallelNotConfiguredError extends Error {
  constructor() {
    super(
      "PARALLEL_API_KEY is not configured. Fall back to web_search for live lookup, or provision the Parallel integration from Vercel Marketplace.",
    );
    this.name = "ParallelNotConfiguredError";
  }
}

export class ParallelApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ParallelApiError";
    this.status = status;
  }
}

async function parallelRequest<T>(
  path: string,
  options: {
    readonly method: "GET" | "POST" | "DELETE";
    readonly body?: Record<string, unknown>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  },
): Promise<T> {
  const apiKey = parallelApiKey();
  if (!apiKey) {
    throw new ParallelNotConfiguredError();
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  try {
    const response = await fetch(`${PARALLEL_API_BASE}${path}`, {
      method: options.method,
      headers: {
        "x-api-key": apiKey,
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: options.signal
        ? AbortSignal.any([controller.signal, options.signal])
        : controller.signal,
    });
    const text = await response.text();
    const parsed = text
      ? (JSON.parse(text) as Record<string, unknown>)
      : ({} as Record<string, unknown>);
    if (!response.ok) {
      const detail =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.message === "string"
            ? parsed.message
            : `Parallel API error (${response.status})`;
      throw new ParallelApiError(response.status, detail);
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Shopping (`POST /v1/shopping/search`)
// ---------------------------------------------------------------------------

export type ParallelShoppingSearchInput = {
  readonly query: string;
  readonly maxPrice?: number;
  readonly minPrice?: number;
  readonly category?: string;
  readonly maxResults?: number;
  readonly currency?: string;
};

export type ParallelShoppingResult = {
  readonly results?: readonly Record<string, unknown>[];
  readonly items?: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
};

export async function searchParallelShopping(
  input: ParallelShoppingSearchInput,
  signal?: AbortSignal,
): Promise<ParallelShoppingResult> {
  return parallelRequest<ParallelShoppingResult>("/v1/shopping/search", {
    signal,
    method: "POST",
    body: {
      query: input.query,
      ...(typeof input.maxPrice === "number"
        ? { max_price: input.maxPrice }
        : {}),
      ...(typeof input.minPrice === "number"
        ? { min_price: input.minPrice }
        : {}),
      ...(input.category ? { category: input.category } : {}),
      ...(typeof input.maxResults === "number"
        ? { max_results: input.maxResults }
        : { max_results: 8 }),
      ...(input.currency ? { currency: input.currency } : {}),
    },
  });
}

// ---------------------------------------------------------------------------
// Flights (`POST /v1/flights/search`)
// ---------------------------------------------------------------------------

export type ParallelFlightsSearchInput = {
  readonly origin: string;
  readonly destination: string;
  readonly departDate: string;
  readonly returnDate?: string;
  readonly passengers?: number;
  readonly cabinClass?: "economy" | "premium_economy" | "business" | "first";
  readonly maxStops?: number;
  readonly maxResults?: number;
};

export type ParallelFlightsResult = {
  readonly results?: readonly Record<string, unknown>[];
  readonly flights?: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
};

export async function searchParallelFlights(
  input: ParallelFlightsSearchInput,
  signal?: AbortSignal,
): Promise<ParallelFlightsResult> {
  return parallelRequest<ParallelFlightsResult>("/v1/flights/search", {
    signal,
    method: "POST",
    body: {
      origin: input.origin.trim().toUpperCase(),
      destination: input.destination.trim().toUpperCase(),
      departure_date: input.departDate,
      ...(input.returnDate ? { return_date: input.returnDate } : {}),
      passengers: input.passengers ?? 1,
      ...(input.cabinClass ? { cabin_class: input.cabinClass } : {}),
      ...(typeof input.maxStops === "number"
        ? { max_stops: input.maxStops }
        : {}),
      max_results: input.maxResults ?? 8,
    },
  });
}

// ---------------------------------------------------------------------------
// Places (`POST /v1/places/search`)
// ---------------------------------------------------------------------------

export type ParallelPlacesSearchInput = {
  readonly query: string;
  readonly location?: string;
  readonly openNow?: boolean;
  readonly priceLevel?: string;
  readonly maxResults?: number;
};

export type ParallelPlacesResult = {
  readonly results?: readonly Record<string, unknown>[];
  readonly places?: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
};

export async function searchParallelPlaces(
  input: ParallelPlacesSearchInput,
  signal?: AbortSignal,
): Promise<ParallelPlacesResult> {
  return parallelRequest<ParallelPlacesResult>("/v1/places/search", {
    signal,
    method: "POST",
    body: {
      query: input.query,
      ...(input.location ? { location: input.location } : {}),
      ...(typeof input.openNow === "boolean"
        ? { open_now: input.openNow }
        : {}),
      ...(input.priceLevel ? { price_level: input.priceLevel } : {}),
      max_results: input.maxResults ?? 8,
    },
  });
}

// ---------------------------------------------------------------------------
// Hotels (`POST /v1/hotels/search`)
// ---------------------------------------------------------------------------

export type ParallelHotelsSearchInput = {
  readonly destination: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests?: number;
  readonly maxPricePerNight?: number;
  readonly amenities?: readonly string[];
  readonly maxResults?: number;
};

export type ParallelHotelsResult = {
  readonly results?: readonly Record<string, unknown>[];
  readonly hotels?: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
};

export async function searchParallelHotels(
  input: ParallelHotelsSearchInput,
  signal?: AbortSignal,
): Promise<ParallelHotelsResult> {
  return parallelRequest<ParallelHotelsResult>("/v1/hotels/search", {
    signal,
    method: "POST",
    body: {
      destination: input.destination,
      check_in: input.checkIn,
      check_out: input.checkOut,
      guests: input.guests ?? 1,
      ...(typeof input.maxPricePerNight === "number"
        ? { max_price_per_night: input.maxPricePerNight }
        : {}),
      ...(input.amenities && input.amenities.length > 0
        ? { amenities: [...input.amenities] }
        : {}),
      max_results: input.maxResults ?? 8,
    },
  });
}

// ---------------------------------------------------------------------------
// Proactive Monitors (`/v1/monitors`) — full eve Jobs only
// ---------------------------------------------------------------------------

export type ParallelMonitorCadence = "hourly" | "daily" | "weekly";

export type ParallelMonitorRecord = {
  readonly monitor_id?: string;
  readonly id?: string;
  readonly query: string;
  readonly cadence: string;
  readonly status?: string;
  readonly webhook?: { readonly url?: string; readonly event_types?: readonly string[] };
  readonly metadata?: Record<string, string>;
  readonly created_at?: string;
};

export async function createParallelMonitor(input: {
  readonly query: string;
  readonly cadence: ParallelMonitorCadence;
  readonly webhookUrl?: string;
  readonly metadata?: Record<string, string>;
}): Promise<ParallelMonitorRecord> {
  return parallelRequest<ParallelMonitorRecord>("/v1/monitors", {
    method: "POST",
    body: {
      query: input.query,
      cadence: input.cadence,
      ...(input.webhookUrl
        ? {
            webhook: {
              url: input.webhookUrl,
              event_types: ["monitor.event.detected"],
            },
          }
        : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    },
  });
}

export async function listParallelMonitors(): Promise<{
  readonly monitors?: readonly ParallelMonitorRecord[];
  readonly items?: readonly ParallelMonitorRecord[];
}> {
  return parallelRequest("/v1/monitors", { method: "GET" });
}

export async function deleteParallelMonitor(
  monitorId: string,
): Promise<{ readonly deleted?: boolean; readonly id?: string }> {
  return parallelRequest(
    `/v1/monitors/${encodeURIComponent(monitorId.trim())}`,
    { method: "DELETE" },
  );
}

/**
 * Verify Parallel webhook signature (`webhook-signature` / `x-parallel-signature`)
 * using HMAC-SHA256 with `PARALLEL_WEBHOOK_SECRET`.
 */
export function verifyParallelWebhookSignature(input: {
  readonly rawBody: string;
  readonly signatureHeader: string | null;
  readonly webhookId?: string | null;
  readonly webhookTimestamp?: string | null;
  readonly secret?: string;
}): boolean {
  const secret = (
    input.secret ?? process.env.PARALLEL_WEBHOOK_SECRET ?? ""
  ).trim();
  if (!secret || !input.signatureHeader) return false;

  const trimmedSig = input.signatureHeader.trim();
  // Support both Standard Webhooks (`v1,<base64>` signed over `${id}.${ts}.${body}`)
  // and plain hex/base64 HMAC-SHA256 over the raw body.
  const candidates: Buffer[] = [];
  if (input.webhookId && input.webhookTimestamp) {
    const signedPayload = `${input.webhookId}.${input.webhookTimestamp}.${input.rawBody}`;
    const rawSecret = secret.startsWith("whsec_")
      ? Buffer.from(secret.slice("whsec_".length), "base64")
      : Buffer.from(secret, "utf8");
    candidates.push(createHmac("sha256", rawSecret).update(signedPayload).digest());
  }
  candidates.push(createHmac("sha256", secret).update(input.rawBody).digest());

  const tokens = trimmedSig.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const value = token.startsWith("v1,")
      ? token.slice(3)
      : token.startsWith("sha256=")
        ? token.slice(7)
        : token;
    for (const encoding of ["base64", "hex"] as const) {
      let decoded: Buffer;
      try {
        decoded = Buffer.from(value, encoding);
      } catch {
        continue;
      }
      for (const expected of candidates) {
        if (
          decoded.length === expected.length &&
          timingSafeEqual(decoded, expected)
        ) {
          return true;
        }
      }
    }
  }
  return false;
}
