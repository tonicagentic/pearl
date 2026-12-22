import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTION_BETTERSTACK_ALLOWLIST,
  CONNECTION_BETTERSTACK_DIAGNOSTIC_TOOLS,
  CONNECTION_COMPOSE_ALLOWLISTS,
  CONNECTION_EXPO_ALLOWLIST,
  CONNECTION_EXPO_DIAGNOSTIC_TOOLS,
  CONNECTION_NEON_ALLOWLIST,
  CONNECTION_NEON_DIAGNOSTIC_TOOLS,
  CONNECTION_READONLY_ALLOWLISTS,
  CONNECTION_SHEETS_ALLOWLIST,
  CONNECTION_VERCEL_ALLOWLIST,
  CONNECTION_VERCEL_BLOCKLIST,
  CONNECTION_VERCEL_DIAGNOSTIC_TOOLS,
  CONNECTION_WRITE_TOOLS,
  VERCEL_CODER_WRITE_TOOLS_FULL,
  looksLikeWriteOrLogTool,
} from "../agent/lib/connection-allowlists.ts";
import {
  bareConnectionToolName,
  isReadOnlyMcpToolName,
  writePrefixApproval,
  writeToolApproval,
} from "../agent/lib/connection-approval.ts";
import { canStartConnectionAuthorization } from "../lib/connections/availability.ts";
import {
  CONNECTION_IDS,
  CONNECTION_OPT_IN_ENV,
  connectionConfiguration,
  connectionSubjectForUser,
  googleWorkspaceConfiguration,
  isConnectionId,
  legacyConnectionConfiguration,
} from "../lib/connections/catalog.ts";
import {
  VAULT_PROVIDER_IDS,
  VAULT_PROVIDER_SPECS,
  isVaultProviderId,
} from "../lib/connections/credential-providers.ts";
import { decryptSecret, encryptSecret } from "../lib/crypto/secrets.ts";
import {
  BETTERSTACK_OAUTH_SCOPES,
  EXPO_OAUTH_SCOPES,
  GITHUB_OAUTH_SCOPES,
  GMAIL_OAUTH_SCOPES,
  NEON_OAUTH_SCOPES,
  SHEETS_OAUTH_SCOPES,
  connectionTokenParams,
} from "../lib/connections/oauth-scopes.ts";

test("only fixed provider ids are accepted", () => {
  assert.deepEqual(CONNECTION_IDS, [
    "gmail",
    "calendar",
    "drive",
    "docs",
    "slides",
    "sheets",
    "google-contacts",
    "google-cloud",
    "github",
    "vercel",
    "expo",
    "neon",
    "betterstack",
    "slack",
    "outlook",
    "notion",
    "figma",
    "sentry",
    "stripe",
    "posthog",
    "brex",
    "resend",
    "docusign",
  ]);
  assert.equal(isConnectionId("github"), true);
  assert.equal(isConnectionId("gmail"), true);
  assert.equal(isConnectionId("expo"), true);
  assert.equal(isConnectionId("neon"), true);
  assert.equal(isConnectionId("betterstack"), true);
  assert.equal(isConnectionId("notion"), true);
  assert.equal(isConnectionId("stripe"), true);
  assert.equal(isConnectionId("sentry"), true);
  assert.equal(isConnectionId("posthog"), true);
  assert.equal(isConnectionId("brex"), true);
  assert.equal(isConnectionId("resend"), true);
  assert.equal(isConnectionId("docs"), true);
  assert.equal(isConnectionId("slides"), true);
  assert.equal(isConnectionId("google-contacts"), true);
  assert.equal(isConnectionId("google-cloud"), true);
  assert.equal(isConnectionId("xero"), false);
  assert.equal(isConnectionId("tempo"), false);
  assert.equal(isConnectionId("stubhub"), false);
  assert.equal(isConnectionId("other"), false);
  assert.equal(isConnectionId({ id: "github" }), false);
});

test("durable Connect grant subject matches eve's Better Auth principal", () => {
  assert.deepEqual(connectionSubjectForUser("user-one"), {
    type: "user",
    id: "user-one",
    issuer: "better-auth",
  });
  assert.notDeepEqual(
    connectionSubjectForUser("user-two"),
    connectionSubjectForUser("user-one"),
  );
});

test("opt-in Google, GitHub, Vercel, and coder connectors need env vars", () => {
  assert.equal(connectionConfiguration("gmail", {}).connector, null);
  assert.equal(
    connectionConfiguration("gmail", { GMAIL_CONNECTOR: "gmail/test" })
      .connector,
    "gmail/test",
  );
  assert.equal(connectionConfiguration("calendar", {}).connector, null);
  assert.equal(
    connectionConfiguration("calendar", {
      CALENDAR_CONNECTOR: "calendar/test",
    }).connector,
    "calendar/test",
  );
  assert.equal(connectionConfiguration("drive", {}).connector, null);
  assert.equal(
    connectionConfiguration("drive", { DRIVE_CONNECTOR: "drive/test" })
      .connector,
    "drive/test",
  );
  assert.equal(connectionConfiguration("github", {}).connector, null);
  assert.equal(
    connectionConfiguration("github", { GITHUB_CONNECTOR: "github/test" })
      .connector,
    "github/test",
  );
  assert.equal(connectionConfiguration("vercel", {}).connector, null);
  assert.equal(
    connectionConfiguration("vercel", { VERCEL_CONNECTOR: "vercel/test" })
      .connector,
    "vercel/test",
  );
  assert.equal(connectionConfiguration("expo", {}).connector, null);
  assert.equal(
    connectionConfiguration("expo", { EXPO_CONNECTOR: "expo/pearl-expo" })
      .connector,
    "expo/pearl-expo",
  );
  assert.equal(connectionConfiguration("neon", {}).connector, null);
  assert.equal(
    connectionConfiguration("neon", { NEON_CONNECTOR: "mcp.neon.tech/pearl-neon" })
      .connector,
    "mcp.neon.tech/pearl-neon",
  );
  assert.equal(connectionConfiguration("betterstack", {}).connector, null);
  assert.equal(
    connectionConfiguration("betterstack", {
      BETTERSTACK_CONNECTOR: "mcp.betterstack.com/pearl-betterstack",
    }).connector,
    "mcp.betterstack.com/pearl-betterstack",
  );
  assert.equal(connectionConfiguration("sheets", {}).connector, null);
  assert.equal(
    connectionConfiguration("sheets", { SHEETS_CONNECTOR: "sheets/test" })
      .connector,
    "sheets/test",
  );
});

test("one Workspace connector backs every non-Cloud Google product", () => {
  const env = {
    GOOGLE_WORKSPACE_CONNECTOR: "google/pearl-workspace",
    GMAIL_CONNECTOR: "google/legacy-gmail",
  };
  for (const id of [
    "gmail",
    "calendar",
    "drive",
    "docs",
    "slides",
    "sheets",
    "google-contacts",
  ]) {
    assert.equal(
      connectionConfiguration(id, env).connector,
      "google/pearl-workspace",
    );
  }
  assert.equal(connectionConfiguration("google-cloud", env).connector, null);
  assert.equal(
    legacyConnectionConfiguration("gmail", env).connector,
    "google/legacy-gmail",
  );
  assert.equal(
    googleWorkspaceConfiguration(env).connector,
    "google/pearl-workspace",
  );
});

test("hosted MCP and Figma/GCP connectors stay unavailable until env is set", () => {
  const cases = [
    ["stripe", "STRIPE_CONNECTOR", "stripe/pearl-stripe", "Stripe"],
    ["figma", "FIGMA_CONNECTOR", "figma/pearl-figma", "Figma"],
    ["brex", "BREX_CONNECTOR", "brex/pearl-brex", "Brex"],
    [
      "google-cloud",
      "GOOGLE_CLOUD_CONNECTOR",
      "google/pearl-gcp",
      "Google Cloud",
    ],
    ["sentry", "SENTRY_CONNECTOR", "sentry/pearl-sentry", "Sentry"],
    ["posthog", "POSTHOG_CONNECTOR", "posthog/pearl-posthog", "PostHog"],
    ["notion", "NOTION_CONNECTOR", "notion/pearl-notion", "Notion"],
    ["resend", "RESEND_CONNECTOR", "resend/pearl-resend", "Resend"],
  ];
  for (const [id, envKey, uid, label] of cases) {
    assert.equal(CONNECTION_OPT_IN_ENV[id], envKey);
    const missing = connectionConfiguration(id, {});
    assert.equal(missing.connector, null);
    assert.equal(
      missing.reason,
      `A ${label} connector has not been configured.`,
    );
    const configured = connectionConfiguration(id, { [envKey]: ` ${uid} ` });
    assert.equal(configured.connector, uid);
  }
});

test("Connect is allowed for configured grants, including transient verify failures", () => {
  assert.equal(canStartConnectionAuthorization("not-connected"), true);
  assert.equal(canStartConnectionAuthorization("available"), true);
  assert.equal(canStartConnectionAuthorization("unknown"), true);
  assert.equal(canStartConnectionAuthorization("unavailable"), false);
  assert.equal(canStartConnectionAuthorization("connected"), false);
  assert.equal(canStartConnectionAuthorization(undefined), false);
});

test("read-only allowlists exclude write and log tools", () => {
  for (const [id, tools] of Object.entries(CONNECTION_READONLY_ALLOWLISTS)) {
    assert.ok(tools.length > 0, id);
    for (const name of tools) {
      assert.equal(
        looksLikeWriteOrLogTool(name),
        false,
        `${id} allowlist includes write/log tool ${name}`,
      );
    }
  }
  assert.equal(looksLikeWriteOrLogTool("create_draft"), true);
  assert.equal(looksLikeWriteOrLogTool("create-invoice"), true);
  assert.equal(looksLikeWriteOrLogTool("get_runtime_logs"), true);
  assert.equal(looksLikeWriteOrLogTool("deploy_to_vercel"), true);
  assert.equal(looksLikeWriteOrLogTool("buy_domain"), true);
  assert.equal(looksLikeWriteOrLogTool("list_deployments"), false);
  assert.equal(looksLikeWriteOrLogTool("list-profit-and-loss"), false);
});

test("read-only Gmail allowlist stays free of create_draft; compose list adds writes", () => {
  assert.equal(
    CONNECTION_READONLY_ALLOWLISTS.gmail.includes("create_draft"),
    false,
  );
  assert.deepEqual(
    CONNECTION_COMPOSE_ALLOWLISTS.gmail.filter(
      (name) => !CONNECTION_READONLY_ALLOWLISTS.gmail.includes(name),
    ),
    [...CONNECTION_WRITE_TOOLS.gmail],
  );
  assert.equal(CONNECTION_WRITE_TOOLS.gmail.includes("send_message"), false);
});

test("Sheets write tools are the ones that need approval", () => {
  for (const name of CONNECTION_WRITE_TOOLS.sheets) {
    assert.ok(CONNECTION_SHEETS_ALLOWLIST.includes(name), name);
  }
  for (const name of CONNECTION_READONLY_ALLOWLISTS.sheets) {
    assert.equal(CONNECTION_WRITE_TOOLS.sheets.includes(name), false, name);
  }
});

test("Expo allowlist splits reads, diagnostics, and approval-gated writes", () => {
  for (const name of CONNECTION_READONLY_ALLOWLISTS.expo) {
    assert.equal(
      looksLikeWriteOrLogTool(name),
      false,
      `expo readonly includes write/log tool ${name}`,
    );
    assert.equal(CONNECTION_WRITE_TOOLS.expo.includes(name), false, name);
  }
  for (const name of CONNECTION_EXPO_DIAGNOSTIC_TOOLS) {
    assert.ok(looksLikeWriteOrLogTool(name), name);
    assert.ok(CONNECTION_EXPO_ALLOWLIST.includes(name), name);
    assert.equal(
      CONNECTION_READONLY_ALLOWLISTS.expo.includes(name),
      false,
      name,
    );
  }
  for (const name of CONNECTION_WRITE_TOOLS.expo) {
    assert.ok(CONNECTION_EXPO_ALLOWLIST.includes(name), name);
    assert.equal(
      CONNECTION_READONLY_ALLOWLISTS.expo.includes(name),
      false,
      name,
    );
  }
  assert.ok(CONNECTION_WRITE_TOOLS.expo.includes("simulator_start"));
  assert.ok(CONNECTION_WRITE_TOOLS.expo.includes("build_run"));
  assert.equal(CONNECTION_EXPO_ALLOWLIST.includes("sandbox_exec"), false);
  assert.equal(
    CONNECTION_EXPO_ALLOWLIST.includes("appstore_reply_review"),
    false,
  );
  assert.deepEqual(connectionTokenParams("expo").scopes, [...EXPO_OAUTH_SCOPES]);
  assert.deepEqual(EXPO_OAUTH_SCOPES, ["mcp:access"]);
});

test("Neon allowlist splits reads, diagnostics, and approval-gated writes", () => {
  for (const name of CONNECTION_READONLY_ALLOWLISTS.neon) {
    assert.equal(
      looksLikeWriteOrLogTool(name),
      false,
      `neon readonly includes write/log tool ${name}`,
    );
    assert.equal(CONNECTION_WRITE_TOOLS.neon.includes(name), false, name);
  }
  for (const name of CONNECTION_NEON_DIAGNOSTIC_TOOLS) {
    assert.ok(looksLikeWriteOrLogTool(name), name);
    assert.ok(CONNECTION_NEON_ALLOWLIST.includes(name), name);
  }
  assert.ok(CONNECTION_WRITE_TOOLS.neon.includes("run_sql"));
  assert.ok(CONNECTION_WRITE_TOOLS.neon.includes("create_project"));
  assert.equal(
    CONNECTION_READONLY_ALLOWLISTS.neon.includes("run_sql"),
    false,
  );
  assert.deepEqual(connectionTokenParams("neon").scopes, [...NEON_OAUTH_SCOPES]);
});

test("Better Stack allowlist splits reads, diagnostics, and approval-gated writes", () => {
  for (const name of CONNECTION_READONLY_ALLOWLISTS.betterstack) {
    assert.equal(
      looksLikeWriteOrLogTool(name),
      false,
      `betterstack readonly includes write/log tool ${name}`,
    );
    assert.equal(CONNECTION_WRITE_TOOLS.betterstack.includes(name), false, name);
  }
  for (const name of CONNECTION_BETTERSTACK_DIAGNOSTIC_TOOLS) {
    assert.ok(looksLikeWriteOrLogTool(name), name);
    assert.ok(CONNECTION_BETTERSTACK_ALLOWLIST.includes(name), name);
  }
  assert.ok(CONNECTION_WRITE_TOOLS.betterstack.includes("create_incident"));
  assert.ok(CONNECTION_WRITE_TOOLS.betterstack.includes("acknowledge_incident"));
  assert.ok(CONNECTION_READONLY_ALLOWLISTS.betterstack.includes("monitors"));
  assert.deepEqual(connectionTokenParams("betterstack").scopes, [
    ...BETTERSTACK_OAUTH_SCOPES,
  ]);
});

test("Vercel allowlist splits parent reads, coder diagnostics, and approval-gated writes", () => {
  for (const name of CONNECTION_READONLY_ALLOWLISTS.vercel) {
    assert.equal(
      looksLikeWriteOrLogTool(name),
      false,
      `vercel readonly includes write/log tool ${name}`,
    );
    assert.equal(CONNECTION_WRITE_TOOLS.vercel.includes(name), false, name);
  }
  assert.ok(
    CONNECTION_READONLY_ALLOWLISTS.vercel.includes("search_vercel_documentation"),
  );
  assert.equal(
    CONNECTION_READONLY_ALLOWLISTS.vercel.includes("search_documentation"),
    false,
  );
  for (const name of CONNECTION_VERCEL_DIAGNOSTIC_TOOLS) {
    assert.ok(CONNECTION_VERCEL_ALLOWLIST.includes(name), name);
    assert.equal(
      CONNECTION_READONLY_ALLOWLISTS.vercel.includes(name),
      false,
      name,
    );
  }
  assert.ok(looksLikeWriteOrLogTool("get_runtime_logs"));
  assert.ok(looksLikeWriteOrLogTool("get_runtime_errors"));
  // Build/event helpers stay on the coder diagnostic list even when the
  // name does not match the generic log heuristic.
  assert.ok(
    CONNECTION_VERCEL_DIAGNOSTIC_TOOLS.includes("list_deployment_events"),
  );
  for (const name of CONNECTION_WRITE_TOOLS.vercel) {
    assert.ok(CONNECTION_VERCEL_ALLOWLIST.includes(name), name);
    assert.equal(
      CONNECTION_READONLY_ALLOWLISTS.vercel.includes(name),
      false,
      name,
    );
  }
  assert.ok(CONNECTION_WRITE_TOOLS.vercel.includes("create_deployment"));
  assert.ok(CONNECTION_WRITE_TOOLS.vercel.includes("create_project_env"));
  assert.ok(CONNECTION_WRITE_TOOLS.vercel.includes("edit_project_env"));
  assert.equal(
    CONNECTION_WRITE_TOOLS.vercel.includes("pause_project"),
    false,
    "pause_project stays off ship-core (see VERCEL_CODER_WRITE_TOOLS_FULL)",
  );
  assert.ok(
    VERCEL_CODER_WRITE_TOOLS_FULL.includes("pause_project"),
    "full archive still lists pause_project for restore",
  );
  assert.ok(CONNECTION_VERCEL_ALLOWLIST.includes("get_runtime_logs"));
  assert.ok(CONNECTION_VERCEL_ALLOWLIST.includes("filter_project_envs"));
  assert.equal(
    CONNECTION_VERCEL_ALLOWLIST.includes("list_ai_gateway_models"),
    false,
    "AI gateway admin stays off ship-core",
  );
  for (const name of ["authorize_team_access", "authorize_team_sso"]) {
    assert.ok(
      CONNECTION_READONLY_ALLOWLISTS.vercel.includes(name),
      `${name} stays on parent readonly (consent link; browser is the approval)`,
    );
    assert.ok(CONNECTION_VERCEL_ALLOWLIST.includes(name), name);
    assert.equal(
      CONNECTION_WRITE_TOOLS.vercel.includes(name),
      false,
      `${name} is not write-gated`,
    );
    assert.equal(
      CONNECTION_VERCEL_BLOCKLIST.includes(name),
      false,
      `${name} is not blocked`,
    );
    assert.equal(looksLikeWriteOrLogTool(name), false, name);
  }
  for (const name of CONNECTION_VERCEL_BLOCKLIST) {
    assert.equal(CONNECTION_VERCEL_ALLOWLIST.includes(name), false, name);
    assert.equal(CONNECTION_WRITE_TOOLS.vercel.includes(name), false, name);
    assert.equal(
      CONNECTION_READONLY_ALLOWLISTS.vercel.includes(name),
      false,
      name,
    );
  }
  assert.ok(CONNECTION_VERCEL_BLOCKLIST.includes("buy_domain"));
  assert.ok(CONNECTION_VERCEL_BLOCKLIST.includes("create_ai_gateway_api_key"));
  assert.ok(
    CONNECTION_VERCEL_BLOCKLIST.includes("accept_project_transfer_request"),
  );
});

test("write approval asks for writes, denies in plan mode, passes reads", () => {
  const ctx = (toolName) => ({ toolName });
  const agentMode = writeToolApproval(CONNECTION_WRITE_TOOLS.sheets, {
    planMode: () => false,
  });
  assert.equal(typeof agentMode, "object");
  assert.equal(typeof agentMode.request, "function");
  assert.equal(typeof agentMode.prompt, "function");
  assert.equal(agentMode.request(ctx("sheets__update_values")), "user-approval");
  assert.equal(agentMode.request(ctx("update_spreadsheet")), "user-approval");
  assert.equal(agentMode.request(ctx("sheets__get_values")), "not-applicable");
  assert.equal(
    agentMode.request(ctx("sheets__get_spreadsheet")),
    "not-applicable",
  );
  assert.match(
    agentMode.prompt({
      toolName: "sheets__update_values",
      input: { range: "A1:B2" },
      callId: "call_1",
    }),
    /Approve Update values/i,
  );

  const planMode = writeToolApproval(CONNECTION_WRITE_TOOLS.sheets, {
    planMode: () => true,
  });
  assert.equal(planMode.request(ctx("sheets__update_values")).type, "denied");
  assert.equal(planMode.request(ctx("sheets__get_values")), "not-applicable");
  assert.equal(bareConnectionToolName("gmail__create_draft"), "create_draft");
});

test("Gmail and Sheets token params request granular Google scopes", () => {
  assert.ok(GMAIL_OAUTH_SCOPES.includes("https://www.googleapis.com/auth/gmail.readonly"));
  assert.ok(GMAIL_OAUTH_SCOPES.includes("https://www.googleapis.com/auth/gmail.compose"));
  assert.equal(
    GMAIL_OAUTH_SCOPES.some((scope) => scope.endsWith("/mail.google.com/")),
    false,
  );
  assert.deepEqual(connectionTokenParams("gmail").scopes, [...GMAIL_OAUTH_SCOPES]);
  assert.deepEqual(connectionTokenParams("sheets").scopes, [...SHEETS_OAUTH_SCOPES]);
});

test("GitHub OAuth scopes stay read-oriented for Copilot MCP", () => {
  assert.ok(GITHUB_OAUTH_SCOPES.includes("openid"));
  assert.ok(GITHUB_OAUTH_SCOPES.includes("offline_access"));
  assert.ok(GITHUB_OAUTH_SCOPES.includes("repo"));
  assert.ok(GITHUB_OAUTH_SCOPES.includes("read:user"));
  assert.equal(GITHUB_OAUTH_SCOPES.includes("write:packages"), false);
});

test("fail-closed MCP prefix approval allows reads and gates writes", () => {
  assert.equal(isReadOnlyMcpToolName("notion__search_pages"), true);
  assert.equal(isReadOnlyMcpToolName("stripe__list_customers"), true);
  assert.equal(isReadOnlyMcpToolName("sentry__get_issue_details"), true);
  assert.equal(isReadOnlyMcpToolName("stripe__create_refund"), false);
  assert.equal(isReadOnlyMcpToolName("resend__send_email"), false);
  assert.equal(isReadOnlyMcpToolName("notion__update_page"), false);
  assert.equal(isReadOnlyMcpToolName("unknown_mutating_op"), false);

  const agentApproval = writePrefixApproval([], { planMode: () => false });
  assert.equal(
    agentApproval.request({ toolName: "stripe__list_invoices" }),
    "not-applicable",
  );
  assert.equal(
    agentApproval.request({ toolName: "stripe__create_refund" }),
    "user-approval",
  );

  const planApproval = writePrefixApproval([], { planMode: () => true });
  assert.equal(
    planApproval.request({ toolName: "resend__send_email" }).type,
    "denied",
  );
  assert.equal(
    planApproval.request({ toolName: "posthog__query_insights" }),
    "not-applicable",
  );
});

test("vault credential providers cover all non-OAuth real-API connectors and encrypt round-trip", () => {
  assert.deepEqual(VAULT_PROVIDER_IDS, [
    "typefully",
    "luma",
    "apple-developer",
    "icloud-mail",
    "shopify",
    "ticketmaster",
    "apple-music",
    "expo-publish",
  ]);
  for (const id of VAULT_PROVIDER_IDS) {
    assert.equal(isVaultProviderId(id), true);
    assert.ok(VAULT_PROVIDER_SPECS[id].fields.length > 0, id);
  }
  assert.equal(isVaultProviderId("stubhub"), false);

  const testEnv = {
    USER_SECRETS_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  };
  const payload = JSON.stringify({
    shopDomain: "demo.myshopify.com",
    accessToken: "shpat_test_secret_123",
  });
  const encrypted = encryptSecret(payload, "v1", testEnv);
  assert.notEqual(encrypted.ciphertext, payload);
  assert.equal(decryptSecret(encrypted.ciphertext, testEnv), payload);
});

