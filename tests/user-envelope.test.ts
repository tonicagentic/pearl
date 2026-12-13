import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ENVELOPE_PREFIX,
  UserEnvelopeCryptoError,
  decryptNullableUserField,
  decryptUserField,
  decryptUserJson,
  decryptUserStringArray,
  encryptNullableUserField,
  encryptUserField,
  encryptUserJson,
  encryptUserStringArray,
  generateUserDataKey,
  isEncryptedJsonEnvelope,
  isEncryptedUserField,
  unwrapUserDataKey,
  userEnvelopeKeyConfigured,
  wrapUserDataKey,
} from "../lib/crypto/user-envelope-core.ts";

describe("lib/crypto/user-envelope-core", () => {
  it("encrypts and decrypts string fields with enc:v1: prefix", () => {
    const key = generateUserDataKey();
    const plaintext = "Penicillin allergy; blood type O+";
    const encrypted = encryptUserField(plaintext, key);

    assert.ok(encrypted.startsWith(ENVELOPE_PREFIX));
    assert.equal(isEncryptedUserField(encrypted), true);
    assert.notEqual(encrypted, plaintext);
    assert.equal(decryptUserField(encrypted, key), plaintext);
  });

  it("dual-reads legacy plaintext rows without requiring a key", () => {
    const legacy = "Legacy unencrypted note markdown";
    assert.equal(isEncryptedUserField(legacy), false);
    assert.equal(decryptUserField(legacy, null), legacy);
    assert.equal(decryptUserField(legacy, generateUserDataKey()), legacy);
  });

  it("round-trips nullable fields and string arrays", () => {
    const key = generateUserDataKey();
    assert.equal(encryptNullableUserField(null, key), null);
    assert.equal(decryptNullableUserField(null, key), null);

    const encNote = encryptNullableUserField("Dentist appt", key);
    assert.ok(encNote && isEncryptedUserField(encNote));
    assert.equal(decryptNullableUserField(encNote, key), "Dentist appt");

    const encEmails = encryptUserStringArray(
      ["alex@example.com", "alt@example.com"],
      key,
    );
    assert.ok(encEmails.every((v) => isEncryptedUserField(v)));
    assert.deepEqual(decryptUserStringArray(encEmails, key), [
      "alex@example.com",
      "alt@example.com",
    ]);
  });

  it("encrypts and dual-reads JSON payloads (agent_attachment.pages)", () => {
    const key = generateUserDataKey();
    const pages = [
      { page: 1, markdown: "# Tax Summary\n\nSensitive data" },
      { page: 2, markdown: "Line items..." },
    ];

    const wrapped = encryptUserJson(pages, key);
    assert.equal(isEncryptedJsonEnvelope(wrapped), true);
    assert.deepEqual(decryptUserJson(wrapped, key), pages);

    // Legacy plaintext array passes through untouched.
    assert.deepEqual(decryptUserJson(pages, null), pages);
  });

  it("supports master key version rotation and fallback unwrapping", () => {
    const v1Key = Buffer.alloc(32, 0x11).toString("base64");
    const v2Key = Buffer.alloc(32, 0x22).toString("hex");
    const dek = generateUserDataKey();

    // Wrapped under WIKI_MASTER_KEY (v1)
    const wrappedV1 = wrapUserDataKey(dek, { WIKI_MASTER_KEY: v1Key });
    assert.equal(wrappedV1.keyId, "v1");

    // Rotated env: active key is v2, v1 still present as WIKI_MASTER_KEY
    const rotatedEnv = {
      WIKI_MASTER_KEY: v1Key,
      USER_DATA_ACTIVE_KEY_ID: "v2",
      USER_DATA_MASTER_KEY_V2: v2Key,
    };
    assert.deepEqual(
      unwrapUserDataKey(wrappedV1.ciphertext, wrappedV1.keyId, rotatedEnv),
      dek,
    );

    const wrappedV2 = wrapUserDataKey(dek, rotatedEnv);
    assert.equal(wrappedV2.keyId, "v2");
    assert.deepEqual(
      unwrapUserDataKey(wrappedV2.ciphertext, wrappedV2.keyId, rotatedEnv),
      dek,
    );
  });

  it("rejects decryption with wrong data key or missing key on ciphertext", () => {
    const keyA = generateUserDataKey();
    const keyB = generateUserDataKey();
    const ct = encryptUserField("top secret", keyA);

    assert.throws(
      () => decryptUserField(ct, keyB),
      (error: unknown) => error instanceof UserEnvelopeCryptoError,
    );
    assert.throws(
      () => decryptUserField(ct, null),
      (error: unknown) => error instanceof UserEnvelopeCryptoError,
    );
  });

  it("reports unconfigured master key cleanly", () => {
    assert.equal(userEnvelopeKeyConfigured({}), false);
    assert.equal(
      userEnvelopeKeyConfigured({ USER_DATA_MASTER_KEY: "aa".repeat(32) }),
      true,
    );
  });
});
