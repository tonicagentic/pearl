import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canUseCloudSandbox,
  CLOUD_SANDBOX_UPGRADE_MESSAGE,
  CloudSandboxPlanError,
} from "../lib/billing/cloud-sandbox.ts";

describe("cloud sandbox plan access", () => {
  it("allows paid, exempt, and local billing-disabled accounts", () => {
    assert.equal(
      canUseCloudSandbox({
        allowed: true,
        enabled: true,
        exempt: false,
        tier: "paid",
      }),
      true,
    );
    assert.equal(
      canUseCloudSandbox({
        allowed: true,
        enabled: true,
        exempt: true,
        tier: "exempt",
      }),
      true,
    );
    assert.equal(
      canUseCloudSandbox({
        allowed: true,
        enabled: false,
        exempt: false,
        tier: "disabled",
      }),
      true,
    );
  });

  it("blocks free, guest, and billing-paused accounts", () => {
    assert.equal(
      canUseCloudSandbox({
        allowed: true,
        enabled: true,
        exempt: false,
        tier: "free",
      }),
      false,
    );
    assert.equal(
      canUseCloudSandbox({
        allowed: true,
        enabled: true,
        exempt: false,
        tier: "guest",
      }),
      false,
    );
    assert.equal(
      canUseCloudSandbox({
        allowed: false,
        enabled: true,
        exempt: false,
        tier: "paid",
      }),
      false,
    );
  });

  it("exposes a structured upgrade error", () => {
    const error = new CloudSandboxPlanError();
    assert.equal(error.code, "cloud_sandbox_plan_required");
    assert.equal(error.status, 402);
    assert.equal(error.message, CLOUD_SANDBOX_UPGRADE_MESSAGE);
    assert.match(error.message, /requires Pearl Monthly/i);
  });
});
