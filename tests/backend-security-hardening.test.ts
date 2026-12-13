import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  artifactsPrefix,
  isSafeScopedArtifactPathname,
  normalizeArtifactSlug,
} from "../agent/lib/artifacts.ts";
import { BROWSER_SUBNET_DENY } from "../lib/browser/session.ts";
import {
  ConnectedAgentUrlError,
  normalizeConnectedAgentUrl,
} from "../lib/connected-agents/url-safety.ts";
import {
  DESKTOP_RELAY_PORT,
  SCREEN_RELAY_VERSION,
  ensureDesktopSession,
  type DesktopSandbox,
} from "../lib/desktop/session.ts";
import {
  encryptSecret,
  isEncryptedSecretPayload,
} from "../lib/finance/crypto.ts";
import {
  RateLimitError,
  enforceRateLimit,
  getClientIp,
} from "../lib/rate-limit.ts";
import { assertReadOnlySelect } from "../lib/workbench/sql-guard.ts";

describe("artifact path traversal protection", () => {
  const hash = "a".repeat(64);
  const prefix = artifactsPrefix({ principalId: "user-1", principalType: "user" })!;

  it("rejects traversal hidden inside already-scoped artifact keys", () => {
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}/../other/secret.md`), null);
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}/a/../../secret.md`), null);
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}/foo%2e%2e/secret.md`), null);
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}/foo\\bar.md`), null);
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}/foo\0bar.md`), null);
    assert.equal(normalizeArtifactSlug(`artifacts/${hash}//foo.md`), null);
  });

  it("validates scoped artifact pathnames strictly", () => {
    assert.equal(isSafeScopedArtifactPathname(`${prefix}notes/plan.md`, prefix), true);
    assert.equal(isSafeScopedArtifactPathname(`${prefix}../other/plan.md`, prefix), false);
    assert.equal(isSafeScopedArtifactPathname(`${prefix}notes/%2e%2e/plan.md`, prefix), false);
    assert.equal(isSafeScopedArtifactPathname(`${prefix}`, prefix), false);
    assert.equal(isSafeScopedArtifactPathname("artifacts/other/plan.md", prefix), false);
  });
});

describe("workbench SQL read-only guard", () => {
  it("allows benign SELECT and WITH queries", () => {
    assert.equal(assertReadOnlySelect("SELECT id, name FROM users LIMIT 10").ok, true);
    assert.equal(
      assertReadOnlySelect("WITH active AS (SELECT id FROM users) SELECT * FROM active").ok,
      true,
    );
  });

  it("blocks SELECT INTO, locking, and side-effect/DoS functions", () => {
    assert.equal(assertReadOnlySelect("SELECT * INTO hacked FROM users").ok, false);
    assert.equal(assertReadOnlySelect("SELECT pg_sleep(60)").ok, false);
    assert.equal(assertReadOnlySelect("SELECT pg_terminate_backend(123)").ok, false);
    assert.equal(assertReadOnlySelect("SELECT setval('users_id_seq', 1)").ok, false);
    assert.equal(assertReadOnlySelect("SELECT dblink_exec('conn', 'DROP TABLE x')").ok, false);
    assert.equal(assertReadOnlySelect("SELECT pg_read_file('/etc/passwd')").ok, false);
    assert.equal(assertReadOnlySelect("/* comment */ DELETE FROM users").ok, false);
  });
});

describe("connected-agent SSRF URL safety", () => {
  it("rejects IPv6 loopback, IPv4-mapped IPv6 hex, CGNAT, and NAT64", () => {
    for (const bad of [
      "https://[::1]",
      "https://[::ffff:127.0.0.1]",
      "https://[::ffff:7f00:1]",
      "https://[::ffff:169.254.169.254]",
      "https://[fe80::1]",
      "https://[fc00::1]",
      "https://[64:ff9b::127.0.0.1]",
      "https://100.64.0.1",
      "https://10.0.0.1",
    ]) {
      assert.throws(
        () => normalizeConnectedAgentUrl(bad),
        ConnectedAgentUrlError,
        `expected ${bad} to be rejected`,
      );
    }
  });
});

describe("finance secret ciphertext detection", () => {
  it("matches valid AES-GCM payloads and rejects plaintexts containing two colons", () => {
    const encrypted = encryptSecret("123-45-6789");
    assert.equal(isEncryptedSecretPayload(encrypted), true);
    assert.equal(isEncryptedSecretPayload("12:34:56"), false);
    assert.equal(isEncryptedSecretPayload("acct:routing:number"), false);
    assert.equal(isEncryptedSecretPayload("not:valid:payload"), false);
  });
});

describe("rate-limit local fallback and IP extraction", () => {
  it("prefers x-vercel-forwarded-for over x-forwarded-for", () => {
    const req = new Request("https://pearl.diy/api/auth/email-status", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "x-vercel-forwarded-for": "9.9.9.9, 10.0.0.1",
      },
    });
    assert.equal(getClientIp(req), "9.9.9.9");
  });

  it("enforces in-memory rate limits when Redis env is unset", async () => {
    const prevUpstash = process.env.UPSTASH_REDIS_REST_URL;
    const prevKv = process.env.KV_REST_API_URL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.KV_REST_API_URL;
    const key = `test-${Date.now()}-${Math.random()}`;
    try {
      await enforceRateLimit({ prefix: "sec-test", key, limit: 2, windowSeconds: 60 });
      await enforceRateLimit({ prefix: "sec-test", key, limit: 2, windowSeconds: 60 });
      await assert.rejects(
        () => enforceRateLimit({ prefix: "sec-test", key, limit: 2, windowSeconds: 60 }),
        RateLimitError,
      );
    } finally {
      if (prevUpstash !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUpstash;
      if (prevKv !== undefined) process.env.KV_REST_API_URL = prevKv;
    }
  });
});

describe("desktop sandbox egress deny policy and pinned screen-relay", () => {
  it("applies BROWSER_SUBNET_DENY on update and pins screen-relay version", async () => {
    const publicUrl = "https://sb-sec.vercel.run";
    const viewerUrl = `${publicUrl}/#token=sec123`;
    let capturedDeny: readonly string[] | undefined;
    let installCmd = "";

    const sandbox: DesktopSandbox = {
      domain(port) {
        assert.equal(port, DESKTOP_RELAY_PORT);
        return publicUrl;
      },
      async extendTimeout() {},
      async update(params) {
        capturedDeny = params.networkPolicy?.subnets?.deny;
      },
      async runCommand(params) {
        const script = params.args?.join(" ") ?? "";
        if (script.includes("curl")) {
          return { exitCode: 1, stdout: async () => "", stderr: async () => "" };
        }
        installCmd = script;
        return {
          exitCode: 0,
          stdout: async () => `${viewerUrl}\n`,
          stderr: async () => "",
        };
      },
    };

    await ensureDesktopSession("chat-sec", {
      getChatDesktopSession: async () => ({
        desktopSandboxName: null,
        desktopViewerUrl: null,
      }),
      setChatDesktopSession: async () => {},
      getOrCreateSandbox: async () => sandbox,
      getSandbox: async () => {
        throw new Error("missing");
      },
    });

    assert.deepEqual(capturedDeny, [...BROWSER_SUBNET_DENY]);
    assert.ok(installCmd.includes(`screen-relay@${SCREEN_RELAY_VERSION}`));
  });
});
