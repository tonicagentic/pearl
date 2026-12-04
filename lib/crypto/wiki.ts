import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

export class WikiCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WikiCryptoError";
  }
}

/** Minimal env shape for wiki master-key crypto (tests + process.env). */
export type WikiCryptoEnv = {
  [key: string]: string | undefined;
};

/**
 * Resolve the AES-256 master key that wraps per-user wiki data keys.
 * Accepts 32 raw bytes as base64 or 64-char hex.
 *
 * Read via bracket access so Next/Turbopack cannot compile-time-inline a stale
 * `undefined` when the key was added after the module was first bundled.
 */
export function resolveWikiMasterKey(
  env: WikiCryptoEnv = process.env,
): Buffer {
  const raw = (env["WIKI_MASTER_KEY"] ?? process.env["WIKI_MASTER_KEY"])?.trim();
  if (!raw) {
    throw new WikiCryptoError("WIKI_MASTER_KEY is not configured.");
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === KEY_LENGTH) return decoded;
  } catch {
    // Fall through.
  }

  throw new WikiCryptoError(
    "WIKI_MASTER_KEY must be 32 bytes (base64) or 64 hex chars.",
  );
}

export function wikiMasterKeyConfigured(
  env: WikiCryptoEnv = process.env,
): boolean {
  try {
    resolveWikiMasterKey(env);
    return true;
  } catch {
    return false;
  }
}

/** Fresh random 32-byte data key for one user's wiki. */
export function generateWikiDataKey(): Buffer {
  return randomBytes(KEY_LENGTH);
}

/**
 * Wrap a user's data key with the master key. Output is
 * base64(iv || authTag || ciphertext).
 */
export function wrapWikiDataKey(
  dataKey: Buffer,
  keyId = "v1",
  env: WikiCryptoEnv = process.env,
): { ciphertext: string; keyId: string } {
  if (dataKey.length !== KEY_LENGTH) {
    throw new WikiCryptoError("Wiki data key must be 32 bytes.");
  }
  const master = resolveWikiMasterKey(env);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, master, iv);
  const encrypted = Buffer.concat([cipher.update(dataKey), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, authTag, encrypted]);
  return { ciphertext: packed.toString("base64"), keyId };
}

/** Unwrap a value produced by {@link wrapWikiDataKey}. */
export function unwrapWikiDataKey(
  ciphertext: string,
  env: WikiCryptoEnv = process.env,
): Buffer {
  const master = resolveWikiMasterKey(env);
  let packed: Buffer;
  try {
    packed = Buffer.from(ciphertext, "base64");
  } catch {
    throw new WikiCryptoError("Invalid wiki key ciphertext encoding.");
  }
  if (packed.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new WikiCryptoError("Wiki key ciphertext is too short.");
  }
  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const data = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, master, iv);
  decipher.setAuthTag(authTag);
  try {
    const key = Buffer.concat([decipher.update(data), decipher.final()]);
    if (key.length !== KEY_LENGTH) {
      throw new WikiCryptoError("Unwrapped wiki data key has wrong length.");
    }
    return key;
  } catch (error) {
    if (error instanceof WikiCryptoError) throw error;
    throw new WikiCryptoError("Could not unwrap wiki data key.");
  }
}

/**
 * Encrypt UTF-8 wiki field (title or body) with the user's data key.
 * Output is base64(iv || authTag || ciphertext).
 */
export function encryptWikiField(plaintext: string, dataKey: Buffer): string {
  if (dataKey.length !== KEY_LENGTH) {
    throw new WikiCryptoError("Wiki data key must be 32 bytes.");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, dataKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString("base64");
}

/** Decrypt a value produced by {@link encryptWikiField}. */
export function decryptWikiField(
  ciphertext: string,
  dataKey: Buffer,
): string {
  if (dataKey.length !== KEY_LENGTH) {
    throw new WikiCryptoError("Wiki data key must be 32 bytes.");
  }
  let packed: Buffer;
  try {
    packed = Buffer.from(ciphertext, "base64");
  } catch {
    throw new WikiCryptoError("Invalid wiki field ciphertext encoding.");
  }
  // Empty plaintext is valid (iv + tag only). Reject anything shorter.
  if (packed.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new WikiCryptoError("Wiki field ciphertext is too short.");
  }
  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const data = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, dataKey, iv);
  decipher.setAuthTag(authTag);
  try {
    return Buffer.concat([decipher.update(data), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new WikiCryptoError("Could not decrypt wiki field.");
  }
}
