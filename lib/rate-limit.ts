import { Redis } from "@upstash/redis";

type LimitOptions = {
  readonly key: string;
  readonly limit: number;
  readonly prefix: string;
  readonly windowSeconds: number;
  /** Stable for transport retries of one logical request. */
  readonly requestId?: string;
};

export class RateLimitError extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number) {
    super("Too many requests. Please wait a moment and try again.");
    this.retryAfter = retryAfter;
  }
}

let redis: Redis | null | undefined;
let warnedMissingRedis = false;

const LOCAL_RATE_LIMIT_MAX_KEYS = 10_000;
const localRateCounters = new Map<string, { count: number; expiresAt: number; accepted?: Set<string> }>();

function getRedisEnv() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim() || process.env.KV_REST_API_URL?.trim();
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || process.env.KV_REST_API_TOKEN?.trim();

  return url && token ? { token, url } : null;
}

function getRedis() {
  if (redis !== undefined) {
    return redis;
  }

  const env = getRedisEnv();

  if (!env) {
    redis = null;
    return redis;
  }

  redis = new Redis(env);
  return redis;
}

function enforceLocalRateLimit(redisKey: string, nowSec: number, options: LimitOptions) {
  if (localRateCounters.size >= LOCAL_RATE_LIMIT_MAX_KEYS) {
    for (const [key, entry] of localRateCounters) {
      if (entry.expiresAt <= nowSec) {
        localRateCounters.delete(key);
      }
    }
    if (localRateCounters.size >= LOCAL_RATE_LIMIT_MAX_KEYS) {
      const oldest = localRateCounters.keys().next().value;
      if (oldest) localRateCounters.delete(oldest);
    }
  }

  const previous = localRateCounters.get(redisKey);
  const existing = previous && previous.expiresAt > nowSec ? previous : undefined;
  if (options.requestId && existing?.accepted?.has(options.requestId)) return;
  const count = (existing?.count ?? 0) + 1;
  const accepted = existing?.accepted ?? (options.requestId ? new Set<string>() : undefined);
  if (options.requestId && count <= options.limit) accepted?.add(options.requestId);
  localRateCounters.set(redisKey, {
    count,
    accepted,
    expiresAt: nowSec + options.windowSeconds,
  });

  if (count > options.limit) {
    const retryAfter = options.windowSeconds - (nowSec % options.windowSeconds);
    throw new RateLimitError(retryAfter);
  }
}

/**
 * Extract the best-effort client IP from a request. Prefers Vercel's
 * platform-stamped header over raw `x-forwarded-for`.
 */
export function getClientIp(request: Request): string {
  const vercelForwarded = request.headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  return vercelForwarded || realIp || forwarded || "unknown";
}

export async function enforceRateLimit(options: LimitOptions) {
  const client = getRedis();
  const now = Math.floor(Date.now() / 1000);
  const windowId = Math.floor(now / options.windowSeconds);
  const redisKey = `rate:${options.prefix}:${options.key}:${windowId}`;

  if (!client) {
    if (!warnedMissingRedis && process.env.NODE_ENV === "production") {
      warnedMissingRedis = true;
      console.warn(
        "[rate-limit] Upstash/KV Redis is not configured; using per-instance in-memory fallback.",
      );
    }
    enforceLocalRateLimit(redisKey, now, options);
    return;
  }

  if (options.requestId) {
    // Atomically remember only accepted requests. Retries share the original
    // decision even if a later request consumed the last available slot.
    const count = await client.eval<number[], number>(
      `if redis.call('exists', KEYS[2]) == 1 then return 0 end
       local n = redis.call('incr', KEYS[1])
       if n == 1 then redis.call('expire', KEYS[1], ARGV[1]) end
       if n <= tonumber(ARGV[2]) then redis.call('set', KEYS[2], '1', 'EX', ARGV[1]) end
       return n`,
      [redisKey, `${redisKey}:accepted:${options.requestId}`],
      [options.windowSeconds, options.limit],
    );
    if (count > options.limit) throw new RateLimitError(options.windowSeconds - (now % options.windowSeconds));
    return;
  }
  const count = await client.incr(redisKey);

  if (count === 1) {
    await client.expire(redisKey, options.windowSeconds);
  }

  if (count > options.limit) {
    const retryAfter = options.windowSeconds - (now % options.windowSeconds);
    throw new RateLimitError(retryAfter);
  }
}
