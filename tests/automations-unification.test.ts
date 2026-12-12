import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import type { SessionAuthContext } from "eve/context";

import {
  automationApprovalDecision,
  isTrustedAutomationUiAuth,
  withTrustedAutomationUiAuth,
} from "../agent/lib/automation-channel-token.ts";
import { isSilentTurnSettlement } from "../agent/hooks/mobile-push.ts";
import pearlAutomations from "../agent/schedules/pearl-automations.ts";

const sampleAuth: SessionAuthContext = {
  principalId: "user_123",
  principalType: "user",
  authenticator: "better-auth",
  issuer: "better-auth",
  subject: "alex@example.com",
  attributes: { email: "alex@example.com", name: "Alex" },
};

describe("pearl-automations dynamic schedule exposure", () => {
  it("disables auto-generated model schedule tools so all writes mirror to Postgres", () => {
    assert.equal(pearlAutomations.tool, false);
    assert.equal("approval" in pearlAutomations, false);
  });
});

describe("trusted Automations UI approval bypass", () => {
  it("demands user-approval for ordinary chat turns and spoofed tokens", () => {
    assert.equal(isTrustedAutomationUiAuth(sampleAuth), false);
    assert.equal(
      automationApprovalDecision({ auth: { current: sampleAuth } }),
      "user-approval",
    );

    const spoofed: SessionAuthContext = {
      ...sampleAuth,
      attributes: {
        ...sampleAuth.attributes,
        __pearlAutomationUiToken: "forged-token",
      },
    };
    assert.equal(isTrustedAutomationUiAuth(spoofed), false);
    assert.equal(
      automationApprovalDecision({ auth: { current: spoofed } }),
      "user-approval",
    );
  });

  it("bypasses HITL only for auth stamped by the trusted channel while preserving identity", () => {
    const trusted = withTrustedAutomationUiAuth(sampleAuth);
    assert.equal(isTrustedAutomationUiAuth(trusted), true);
    assert.equal(
      automationApprovalDecision({ auth: { current: trusted } }),
      "not-applicable",
    );
    assert.equal(trusted.principalId, sampleAuth.principalId);
    assert.equal(trusted.principalType, sampleAuth.principalType);
    assert.equal(trusted.authenticator, sampleAuth.authenticator);
    assert.equal(trusted.issuer, sampleAuth.issuer);
    assert.equal(trusted.subject, sampleAuth.subject);
    assert.equal(trusted.attributes?.email, "alex@example.com");
  });
});

describe("quiet monitor settlement (no_reply)", () => {
  it("treats completed turns with no reply parts as silent", () => {
    assert.equal(isSilentTurnSettlement({ outcome: "completed", reply: [] }), true);
    assert.equal(isSilentTurnSettlement({ outcome: "completed" }), true);
  });

  it("treats turns with a reply or failure as non-silent", () => {
    assert.equal(
      isSilentTurnSettlement({ outcome: "completed", reply: ["run_1.1"] }),
      false,
    );
    assert.equal(isSilentTurnSettlement({ outcome: "failed", reply: [] }), false);
    assert.equal(
      isSilentTurnSettlement({ outcome: "cancelled", reply: [] }),
      false,
    );
  });

  it("wires opt-in no_reply tool and defers Feed cards until turn.settled", async () => {
    const noReplySource = await readFile("agent/tools/no_reply.ts", "utf8");
    assert.match(noReplySource, /eve\/tools\/no_reply/);

    const channelSource = await readFile("agent/channels/pearl-automation.ts", "utf8");
    assert.match(channelSource, /withTrustedAutomationUiAuth/);
    assert.match(channelSource, /no_reply/);
    assert.doesNotMatch(channelSource, /upsertActionCard/);

    const hookSource = await readFile("agent/hooks/mobile-push.ts", "utf8");
    assert.match(hookSource, /upsertActionCard/);
    assert.match(hookSource, /markChatRead/);

    const listSource = await readFile("agent/tools/list_pearl_automations.ts", "utf8");
    assert.match(listSource, /unmirroredSchedules/);
    assert.match(listSource, /schedules\(pearlAutomations\)/);
  });
});
