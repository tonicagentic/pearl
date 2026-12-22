import assert from "node:assert/strict";
import { test } from "node:test";

import {
  captureE2eEmailVerification,
  demoEmailVerificationEnabled,
  readE2eEmailVerification,
} from "../lib/e2e/helpers.ts";

test("local demo email verification uses the stable 424242 code", () => {
  const priorNodeEnv = process.env.NODE_ENV;
  const priorVercelEnv = process.env.VERCEL_ENV;
  const priorToggle = process.env.PEARL_DEMO_EMAIL_VERIFICATION;
  const priorCode = process.env.PEARL_E2E_EMAIL_VERIFY_CODE;
  try {
    process.env.NODE_ENV = "test";
    delete process.env.VERCEL_ENV;
    delete process.env.PEARL_DEMO_EMAIL_VERIFICATION;
    delete process.env.PEARL_E2E_EMAIL_VERIFY_CODE;
    assert.equal(demoEmailVerificationEnabled(), true);

    captureE2eEmailVerification({
      email: "demo@example.com",
      token: "real-one-time-token",
    });
    assert.equal(
      readE2eEmailVerification({
        email: "demo@example.com",
        code: "424242",
      })?.token,
      "real-one-time-token",
    );
    assert.equal(
      readE2eEmailVerification({
        email: "demo@example.com",
        code: "111111",
      }),
      null,
    );
  } finally {
    process.env.NODE_ENV = priorNodeEnv;
    process.env.VERCEL_ENV = priorVercelEnv;
    process.env.PEARL_DEMO_EMAIL_VERIFICATION = priorToggle;
    process.env.PEARL_E2E_EMAIL_VERIFY_CODE = priorCode;
  }
});

test("demo email verification is disabled in production", () => {
  const priorNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(demoEmailVerificationEnabled(), false);
  } finally {
    process.env.NODE_ENV = priorNodeEnv;
  }
});
