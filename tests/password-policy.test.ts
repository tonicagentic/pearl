import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordValidationMessage,
  validatePassword,
} from "../lib/auth/password-policy.ts";

test("password policy accepts the inclusive 8–128 character boundary", () => {
  assert.equal(validatePassword("a".repeat(PASSWORD_MIN_LENGTH)).valid, true);
  assert.equal(validatePassword("a".repeat(PASSWORD_MAX_LENGTH)).valid, true);
  assert.equal(validatePassword("a".repeat(PASSWORD_MIN_LENGTH - 1)).valid, false);
  assert.equal(validatePassword("a".repeat(PASSWORD_MAX_LENGTH + 1)).valid, false);
});

test("password policy reports length before confirmation mismatch", () => {
  assert.match(passwordValidationMessage("short", "different") ?? "", /at least 8/);
  assert.match(
    passwordValidationMessage("a".repeat(129), "a".repeat(129)) ?? "",
    /no more than 128/,
  );
  assert.equal(passwordValidationMessage("password", "different"), "Passwords don’t match.");
});
