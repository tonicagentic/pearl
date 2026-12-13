import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

export const ENVELOPE_PREFIX = "enc:v1:";

export type EnvelopeCryptoEnv = {
  readonly [key: string]: string | undefined;
};

export type EncryptedJsonEnvelope = {
  readonly __enc: "v1";
  readonly ct: string;
};

export class UserEnvelopeCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserEnvelopeCryptoError";
  }
}

function parseAes256Key(raw: string | undefined): Buffer | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  try {
    const decoded = Buffer.from(trimmed, "base64");
    if (decoded.length === KEY_LENGTH) return decoded;
  } catch {
    // invalid base64
  }
  return null;
}

/**
 * Resolve candidate master keys for wrapping per-user data keys.
 * Supports versioned `USER_DATA_MASTER_KEY_<KEYID>` rotation while maintaining
 * 100% compatibility with existing `wiki_user_key` rows wrapped by `WIKI_MASTER_KEY`.
 */
export function resolveEnvelopeMasterKeyForWrap(
  env: EnvelopeCryptoEnv = process.env,
): { readonly key: Buffer; readonly keyId: string } | null {
  const activeKeyId = (env["USER_DATA_ACTIVE_KEY_ID"] ?? "").trim();
  if (activeKeyId) {
    const versioned = parseAes256Key(
      env[`USER_DATA_MASTER_KEY_${activeKeyId.toUpperCase()}`],
    );
    if (versioned) return { key: versioned, keyId: activeKeyId };
  }

  // Prefer WIKI_MASTER_KEY when present so rows written into wiki_user_key
  // remain readable by lib/db/wiki.ts without key mismatch.
  const wikiMaster = parseAes256Key(env["WIKI_MASTER_KEY"]);
  if (wikiMaster) return { key: wikiMaster, keyId: "v1" };

  const userDataMaster = parseAes256Key(env["USER_DATA_MASTER_KEY"]);
  if (userDataMaster) return { key: userDataMaster, keyId: "udk-v1" };

  const userSecretsMaster = parseAes256Key(env["USER_SECRETS_KEY"]);
  if (userSecretsMaster) return { key: userSecretsMaster, keyId: "usk-v1" };

  return null;
}

/** Candidate master keys ordered by keyId hint for zero-downtime rotation. */
export function resolveEnvelopeMasterKeysForUnwrap(
  keyId = "v1",
  env: EnvelopeCryptoEnv = process.env,
): readonly Buffer[] {
  const candidates: Buffer[] = [];
  const seen = new Set<string>();
  const push = (raw: string | undefined) => {
    const parsed = parseAes256Key(raw);
    if (!parsed) return;
    const hex = parsed.toString("hex");
    if (seen.has(hex)) return;
    seen.add(hex);
    candidates.push(parsed);
  };

  if (keyId && keyId !== "v1") {
    push(env[`USER_DATA_MASTER_KEY_${keyId.toUpperCase()}`]);
  }
  push(env["WIKI_MASTER_KEY"]);
  push(env["USER_DATA_MASTER_KEY"]);
  push(env["USER_SECRETS_KEY"]);

  return candidates;
}

export function userEnvelopeKeyConfigured(
  env: EnvelopeCryptoEnv = process.env,
): boolean {
  return resolveEnvelopeMasterKeyForWrap(env) !== null;
}

export function generateUserDataKey(): Buffer {
  return randomBytes(KEY_LENGTH);
}

export function wrapUserDataKey(
  dataKey: Buffer,
  env: EnvelopeCryptoEnv = process.env,
): { readonly ciphertext: string; readonly keyId: string } {
  if (dataKey.length !== KEY_LENGTH) {
    throw new UserEnvelopeCryptoError("User data key must be 32 bytes.");
  }
  const master = resolveEnvelopeMasterKeyForWrap(env);
  if (!master) {
    throw new UserEnvelopeCryptoError("No user envelope master key configured.");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, master.key, iv);
  const encrypted = Buffer.concat([cipher.update(dataKey), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, authTag, encrypted]);
  return { ciphertext: packed.toString("base64"), keyId: master.keyId };
}

export function unwrapUserDataKey(
  ciphertext: string,
  keyId = "v1",
  env: EnvelopeCryptoEnv = process.env,
): Buffer {
  let packed: Buffer;
  try {
    packed = Buffer.from(ciphertext, "base64");
  } catch {
    throw new UserEnvelopeCryptoError("Invalid wrapped key encoding.");
  }
  if (packed.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new UserEnvelopeCryptoError("Wrapped user data key is too short.");
  }

  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const data = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const candidates = resolveEnvelopeMasterKeysForUnwrap(keyId, env);
  if (candidates.length === 0) {
    throw new UserEnvelopeCryptoError("No master key available to unwrap user key.");
  }

  for (const master of candidates) {
    try {
      const decipher = createDecipheriv(ALGORITHM, master, iv);
      decipher.setAuthTag(authTag);
      const unwrapped = Buffer.concat([decipher.update(data), decipher.final()]);
      if (unwrapped.length === KEY_LENGTH) {
        return unwrapped;
      }
    } catch {
      // Try next candidate master key.
    }
  }

  throw new UserEnvelopeCryptoError("Could not unwrap user data key.");
}

export function isEncryptedUserField(value: string): boolean {
  return value.startsWith(ENVELOPE_PREFIX);
}

/**
 * Encrypt a UTF-8 field with the user's 256-bit DEK.
 * Format: `enc:v1:<base64(iv(12) || authTag(16) || ciphertext)>`.
 */
export function encryptUserField(plaintext: string, dataKey: Buffer | null): string {
  if (!dataKey) return plaintext;
  if (dataKey.length !== KEY_LENGTH) {
    throw new UserEnvelopeCryptoError("User data key must be 32 bytes.");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, dataKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}${Buffer.concat([iv, authTag, encrypted]).toString("base64")}`;
}

/**
 * Dual-read decryptor:
 * - Legacy plaintext values (without `enc:v1:` prefix) are returned as-is.
 * - Encrypted values (`enc:v1:...`) are decrypted using the user's DEK.
 */
export function decryptUserField(value: string, dataKey: Buffer | null): string {
  if (!isEncryptedUserField(value)) {
    return value;
  }
  if (!dataKey) {
    throw new UserEnvelopeCryptoError("Missing user data key for encrypted field.");
  }
  if (dataKey.length !== KEY_LENGTH) {
    throw new UserEnvelopeCryptoError("User data key must be 32 bytes.");
  }
  const encoded = value.slice(ENVELOPE_PREFIX.length);
  const packed = Buffer.from(encoded, "base64");
  if (packed.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new UserEnvelopeCryptoError("Encrypted field payload is too short.");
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
    throw new UserEnvelopeCryptoError("Could not decrypt user field.");
  }
}

export function encryptNullableUserField(
  value: string | null,
  dataKey: Buffer | null,
): string | null {
  if (value === null) return null;
  return encryptUserField(value, dataKey);
}

export function decryptNullableUserField(
  value: string | null,
  dataKey: Buffer | null,
): string | null {
  if (value === null) return null;
  return decryptUserField(value, dataKey);
}

export function encryptUserStringArray(
  values: readonly string[],
  dataKey: Buffer | null,
): string[] {
  if (!dataKey) return [...values];
  return values.map((entry) => encryptUserField(entry, dataKey));
}

export function decryptUserStringArray(
  values: readonly string[],
  dataKey: Buffer | null,
): string[] {
  return values.map((entry) => decryptUserField(entry, dataKey));
}

export function isEncryptedJsonEnvelope(
  value: unknown,
): value is EncryptedJsonEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { __enc?: unknown }).__enc === "v1" &&
    typeof (value as { ct?: unknown }).ct === "string"
  );
}

export function encryptUserJson<T>(
  value: T,
  dataKey: Buffer | null,
): T | EncryptedJsonEnvelope {
  if (!dataKey) return value;
  const serialized = JSON.stringify(value);
  const enc = encryptUserField(serialized, dataKey);
  return {
    __enc: "v1",
    ct: enc.slice(ENVELOPE_PREFIX.length),
  };
}

export function decryptUserJson<T>(
  value: T | EncryptedJsonEnvelope | null,
  dataKey: Buffer | null,
): T | null {
  if (value === null || value === undefined) return null;
  if (!isEncryptedJsonEnvelope(value)) {
    return value as T;
  }
  const plaintext = decryptUserField(`${ENVELOPE_PREFIX}${value.ct}`, dataKey);
  return JSON.parse(plaintext) as T;
}
