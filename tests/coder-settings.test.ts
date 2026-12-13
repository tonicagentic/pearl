import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CoderSettingsError,
  DEFAULT_CODER_SETTINGS,
  coerceCoderSettings,
  normalizeCoderSettings,
} from "../lib/coder/settings.ts";

test("missing values fall back to safe Coder defaults", () => {
  assert.deepEqual(normalizeCoderSettings({}), DEFAULT_CODER_SETTINGS);
});

test("accepted behavior settings and GitHub URLs normalize cleanly", () => {
  const next = normalizeCoderSettings({
    modelMode: "frontier",
    prMode: "ready",
    pushApproval: "auto",
    defaultRepo: "https://github.com/acme/pearl.git",
  });
  assert.deepEqual(next, {
    modelMode: "frontier",
    prMode: "ready",
    pushApproval: "auto",
    defaultRepo: "acme/pearl",
  });
});

test("invalid settings are rejected on write and coerced on read", () => {
  assert.throws(
    () =>
      normalizeCoderSettings({
        modelMode: "ultra" as unknown as "auto",
      }),
    CoderSettingsError,
  );
  assert.throws(
    () => normalizeCoderSettings({ defaultRepo: "not-a-repo" }),
    CoderSettingsError,
  );
  assert.deepEqual(
    coerceCoderSettings({
      modelMode: "unknown",
      prMode: "ready",
      pushApproval: "nope",
      defaultRepo: "bad",
    }),
    {
      modelMode: "auto",
      prMode: "ready",
      pushApproval: "ask",
      defaultRepo: null,
    },
  );
});
