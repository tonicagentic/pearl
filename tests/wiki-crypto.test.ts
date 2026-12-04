import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WikiCryptoError,
  decryptWikiField,
  encryptWikiField,
  generateWikiDataKey,
  resolveWikiMasterKey,
  unwrapWikiDataKey,
  wikiMasterKeyConfigured,
  wrapWikiDataKey,
} from "../lib/crypto/wiki.ts";

describe("lib/crypto/wiki", () => {
  it("wraps and unwraps a data key with a base64 master key", () => {
    const env = {
      WIKI_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    };
    const dataKey = generateWikiDataKey();
    const wrapped = wrapWikiDataKey(dataKey, "v1", env);
    assert.equal(wrapped.keyId, "v1");
    assert.deepEqual(unwrapWikiDataKey(wrapped.ciphertext, env), dataKey);
  });

  it("encrypts title and body with the data key", () => {
    const dataKey = generateWikiDataKey();
    const title = encryptWikiField("Home lab", dataKey);
    const body = encryptWikiField("# Setup\n\nSSH keys live here.", dataKey);
    assert.notEqual(title, "Home lab");
    assert.equal(decryptWikiField(title, dataKey), "Home lab");
    assert.equal(
      decryptWikiField(body, dataKey),
      "# Setup\n\nSSH keys live here.",
    );
  });

  it("round-trips an empty body", () => {
    const dataKey = generateWikiDataKey();
    const empty = encryptWikiField("", dataKey);
    assert.equal(decryptWikiField(empty, dataKey), "");
  });

  it("rejects a missing master key", () => {
    assert.equal(wikiMasterKeyConfigured({}), false);
    assert.throws(
      () => resolveWikiMasterKey({}),
      (error: unknown) =>
        error instanceof WikiCryptoError && /not configured/i.test(error.message),
    );
  });

  it("accepts a 64-char hex master key", () => {
    const env = { WIKI_MASTER_KEY: "cd".repeat(32) };
    assert.equal(resolveWikiMasterKey(env).length, 32);
    const dataKey = Buffer.alloc(32, 1);
    const { ciphertext } = wrapWikiDataKey(dataKey, "v1", env);
    assert.deepEqual(unwrapWikiDataKey(ciphertext, env), dataKey);
  });

  it("does not decrypt with the wrong data key", () => {
    const a = generateWikiDataKey();
    const b = generateWikiDataKey();
    const ciphertext = encryptWikiField("secret docs", a);
    assert.throws(
      () => decryptWikiField(ciphertext, b),
      (error: unknown) => error instanceof WikiCryptoError,
    );
  });
});
