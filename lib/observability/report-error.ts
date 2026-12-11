type ErrorContext = {
  readonly source: string;
  readonly digest?: string;
  readonly path?: string;
  readonly extra?: Readonly<Record<string, unknown>>;
};

function serializeError(error: unknown): {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
} {
  if (error instanceof Error) {
    return {
      name: error.name || "Error",
      message: error.message || "Unknown error",
      stack: error.stack,
    };
  }
  return {
    name: "NonError",
    message: typeof error === "string" ? error : "Unknown error",
  };
}

/**
 * Structured error logger + optional Better Stack / webhook forwarder.
 * Safe in both server routes and client error boundaries; never throws.
 */
export function reportAppError(error: unknown, context: ErrorContext): void {
  const serialized = serializeError(error);
  const payload = {
    level: "error",
    service: "pearl",
    timestamp: new Date().toISOString(),
    source: context.source,
    digest: context.digest,
    path: context.path,
    error: serialized,
    ...(context.extra ? { extra: context.extra } : {}),
  };

  try {
    console.error("[pearl:error]", JSON.stringify(payload));
  } catch {
    console.error("[pearl:error]", serialized.message);
  }

  // Server-side optional remote ingestion (Better Stack or generic webhook).
  if (typeof window !== "undefined") return;

  const betterStackToken = process.env.BETTERSTACK_SOURCE_TOKEN?.trim();
  const betterStackHost =
    process.env.BETTERSTACK_INGESTING_HOST?.trim() ||
    "https://in.logs.betterstack.com";
  const webhookUrl = process.env.OBSERVABILITY_WEBHOOK_URL?.trim();

  if (betterStackToken) {
    void fetch(betterStackHost, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${betterStackToken}`,
      },
      body: JSON.stringify({
        dt: payload.timestamp,
        message: `[${context.source}] ${serialized.message}`,
        ...payload,
      }),
    }).catch(() => {});
  } else if (webhookUrl) {
    void fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }
}
