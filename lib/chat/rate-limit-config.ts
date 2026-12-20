const DEFAULT_SEND_LIMIT = 25;
const DEFAULT_SEND_WINDOW_SECONDS = 60 * 60;

type RateLimitWindow = {
  readonly limit: number;
  readonly windowSeconds: number;
};

function parsePositiveInt(
  value: string | undefined,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  if (parsed < min) return fallback;
  if (parsed > max) return max;
  return parsed;
}

/**
 * Chat send/create limits are env-driven so operators can tune without code
 * changes. Create defaults follow send unless explicitly overridden.
 */
export function getChatRateLimitConfig(): {
  readonly send: RateLimitWindow;
  readonly create: RateLimitWindow;
} {
  const sendLimit = parsePositiveInt(
    process.env.CHAT_SEND_LIMIT_PER_WINDOW,
    DEFAULT_SEND_LIMIT,
    1,
    10_000,
  );
  const sendWindowSeconds = parsePositiveInt(
    process.env.CHAT_SEND_WINDOW_SECONDS,
    DEFAULT_SEND_WINDOW_SECONDS,
    10,
    24 * 60 * 60,
  );
  const createLimit = parsePositiveInt(
    process.env.CHAT_CREATE_LIMIT_PER_WINDOW,
    sendLimit,
    1,
    10_000,
  );
  const createWindowSeconds = parsePositiveInt(
    process.env.CHAT_CREATE_WINDOW_SECONDS,
    sendWindowSeconds,
    10,
    24 * 60 * 60,
  );
  return {
    send: { limit: sendLimit, windowSeconds: sendWindowSeconds },
    create: { limit: createLimit, windowSeconds: createWindowSeconds },
  };
}
