import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { wikiUserKey } from "@/lib/db/schema";
import {
  generateUserDataKey,
  unwrapUserDataKey,
  UserEnvelopeCryptoError,
  userEnvelopeKeyConfigured,
  wrapUserDataKey,
} from "./user-envelope-core";

export * from "./user-envelope-core";

const MAX_KEY_CACHE_SIZE = 500;
const dataKeyCache = new Map<string, Buffer>();

export function clearUserDataKeyCache(): void {
  dataKeyCache.clear();
}

function cacheDataKey(userId: string, key: Buffer): Buffer {
  if (dataKeyCache.size >= MAX_KEY_CACHE_SIZE) {
    const oldest = dataKeyCache.keys().next().value;
    if (oldest) dataKeyCache.delete(oldest);
  }
  dataKeyCache.set(userId, key);
  return key;
}

/**
 * Load or create a user's per-user 256-bit DEK stored in `wiki_user_key`.
 * Returns `null` if no master key is configured in the environment (e.g. local
 * dev without encryption keys), allowing callers to degrade to plaintext safely.
 */
export async function getOrCreateUserDataKey(
  userId: string,
): Promise<Buffer | null> {
  if (!userEnvelopeKeyConfigured()) {
    return null;
  }

  const cached = dataKeyCache.get(userId);
  if (cached) return cached;

  const [existing] = await db
    .select()
    .from(wikiUserKey)
    .where(eq(wikiUserKey.userId, userId))
    .limit(1);

  if (existing) {
    const unwrapped = unwrapUserDataKey(
      existing.dataKeyCiphertext,
      existing.keyId,
    );
    return cacheDataKey(userId, unwrapped);
  }

  const fresh = generateUserDataKey();
  const wrapped = wrapUserDataKey(fresh);
  try {
    await db.insert(wikiUserKey).values({
      userId,
      dataKeyCiphertext: wrapped.ciphertext,
      keyId: wrapped.keyId,
    });
    return cacheDataKey(userId, fresh);
  } catch {
    // Concurrent insert race: read the committed winner.
    const [race] = await db
      .select()
      .from(wikiUserKey)
      .where(eq(wikiUserKey.userId, userId))
      .limit(1);
    if (!race) {
      throw new UserEnvelopeCryptoError("Could not create user data key.");
    }
    const unwrapped = unwrapUserDataKey(race.dataKeyCiphertext, race.keyId);
    return cacheDataKey(userId, unwrapped);
  }
}

/**
 * Load a user's DEK if one exists (without creating a row on pure read paths).
 */
export async function getUserDataKeyIfPresent(
  userId: string,
): Promise<Buffer | null> {
  const cached = dataKeyCache.get(userId);
  if (cached) return cached;

  const [existing] = await db
    .select()
    .from(wikiUserKey)
    .where(eq(wikiUserKey.userId, userId))
    .limit(1);
  if (!existing) return null;

  const unwrapped = unwrapUserDataKey(existing.dataKeyCiphertext, existing.keyId);
  return cacheDataKey(userId, unwrapped);
}
