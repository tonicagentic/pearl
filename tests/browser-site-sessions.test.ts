import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  encryptSecret,
  decryptSecret,
  credentialsKeyConfigured,
} from "../lib/crypto/secrets.ts";
import { normalizeSiteDomain } from "../lib/browser/site-sessions.ts";

describe("browser site session crypto round-trip", () => {
  it("encrypts and decrypts storageState payloads when a key is configured", () => {
    if (!credentialsKeyConfigured()) {
      assert.equal(
        normalizeSiteDomain("https://opentable.com/book"),
        "opentable.com",
      );
      return;
    }

    const payload = JSON.stringify({
      cookies: [{ name: "sid", value: "secret", domain: ".example.com" }],
      origins: [],
    });
    const { ciphertext } = encryptSecret(payload);
    assert.ok(!ciphertext.includes("secret"));
    assert.equal(decryptSecret(ciphertext), payload);
  });
});
