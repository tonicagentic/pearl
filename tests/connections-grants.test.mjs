import assert from "node:assert/strict";
import test from "node:test";

import {
  githubPushDeniedMessage,
  looksLikeGithubGrantDenial,
  vercelTokenUnavailableMessage,
} from "../lib/connections/grant-errors.ts";
import {
  GRANT_SCOPE_CATALOGS,
  missingFromGranted,
  requestedScopesFor,
  verifiableScopesFor,
} from "../lib/connections/grant-scopes.ts";
import {
  BETTERSTACK_OAUTH_SCOPES,
  EXPO_OAUTH_SCOPES,
  GITHUB_OAUTH_SCOPES,
  GMAIL_OAUTH_SCOPES,
  GOOGLE_WORKSPACE_OAUTH_SCOPES,
  NEON_OAUTH_SCOPES,
} from "../lib/connections/oauth-scopes.ts";

test("requestedScopesFor returns catalog scopes for github and gmail", () => {
  assert.deepEqual(requestedScopesFor("github"), [...GITHUB_OAUTH_SCOPES]);
  assert.deepEqual(requestedScopesFor("gmail"), [...GMAIL_OAUTH_SCOPES]);
  assert.deepEqual(requestedScopesFor("vercel"), []);
  assert.deepEqual(requestedScopesFor("expo"), [...EXPO_OAUTH_SCOPES]);
  assert.deepEqual(requestedScopesFor("neon"), [...NEON_OAUTH_SCOPES]);
  assert.deepEqual(requestedScopesFor("betterstack"), [
    ...BETTERSTACK_OAUTH_SCOPES,
  ]);
  assert.deepEqual(GRANT_SCOPE_CATALOGS.github, GITHUB_OAUTH_SCOPES);
  assert.deepEqual(GRANT_SCOPE_CATALOGS.expo, EXPO_OAUTH_SCOPES);
  assert.deepEqual(GRANT_SCOPE_CATALOGS.neon, NEON_OAUTH_SCOPES);
  assert.deepEqual(GRANT_SCOPE_CATALOGS.betterstack, BETTERSTACK_OAUTH_SCOPES);
});

test("Google Workspace consent deduplicates all non-Cloud product scopes", () => {
  assert.equal(
    GOOGLE_WORKSPACE_OAUTH_SCOPES.length,
    new Set(GOOGLE_WORKSPACE_OAUTH_SCOPES).size,
  );
  for (const scope of GMAIL_OAUTH_SCOPES) {
    assert.ok(GOOGLE_WORKSPACE_OAUTH_SCOPES.includes(scope));
  }
  assert.ok(
    GOOGLE_WORKSPACE_OAUTH_SCOPES.includes(
      "https://www.googleapis.com/auth/calendar.events",
    ),
  );
  assert.ok(
    GOOGLE_WORKSPACE_OAUTH_SCOPES.includes(
      "https://www.googleapis.com/auth/spreadsheets",
    ),
  );
  assert.equal(
    GOOGLE_WORKSPACE_OAUTH_SCOPES.includes(
      "https://www.googleapis.com/auth/cloud-platform.read-only",
    ),
    false,
  );
});

test("missingFromGranted finds compose and repo gaps", () => {
  assert.deepEqual(
    missingFromGranted(
      [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.compose",
      ],
      ["https://www.googleapis.com/auth/gmail.readonly"],
    ),
    ["https://www.googleapis.com/auth/gmail.compose"],
  );
  assert.deepEqual(
    missingFromGranted(["openid", "repo", "read:org"], ["openid", "read:org"]),
    ["repo"],
  );
  assert.equal(missingFromGranted(["repo"], undefined), undefined);
  assert.deepEqual(missingFromGranted(["repo"], ["repo", "gist"]), []);
});

test("verifiableScopesFor ignores GitHub OIDC meta-scopes not returned in X-OAuth-Scopes", () => {
  const githubVerifiable = verifiableScopesFor("github");
  assert.equal(githubVerifiable.includes("openid"), false);
  assert.equal(githubVerifiable.includes("offline_access"), false);
  assert.ok(githubVerifiable.includes("repo"));
  assert.deepEqual(
    missingFromGranted(githubVerifiable, [
      "repo",
      "read:org",
      "read:user",
      "user:email",
    ]),
    [],
  );
  assert.deepEqual(
    missingFromGranted(githubVerifiable, ["read:org", "read:user", "user:email"]),
    ["repo"],
  );
});

test("grant denial copy points at Settings, not the user account", () => {
  const github = githubPushDeniedMessage("tonicagentic");
  assert.match(github, /Settings → GitHub/);
  assert.match(github, /tonicagentic/);
  assert.doesNotMatch(github, /your GitHub account lacks/i);

  const withManage = githubPushDeniedMessage(
    "tonicagentic",
    "https://github.com/settings/connections/applications/abc",
  );
  assert.match(
    withManage,
    /https:\/\/github\.com\/settings\/connections\/applications\/abc/,
  );
  assert.match(withManage, /tonicagentic/);

  const vercel = vercelTokenUnavailableMessage("missing connector");
  assert.match(vercel, /Settings → Vercel/);

  assert.equal(
    looksLikeGithubGrantDenial(
      "remote: Permission to tonicagentic/pearl denied (HTTP 403)",
    ),
    true,
  );
  assert.equal(looksLikeGithubGrantDenial("Everything up-to-date"), false);
});
