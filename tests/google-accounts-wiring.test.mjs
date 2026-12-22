import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

test("Google account migration preserves mail identities and adds shared subjects", async () => {
  const migration = await source(
    "lib/db/migrations/0105_google_accounts.sql",
  );
  assert.match(migration, /RENAME TO "google_account"/);
  assert.match(migration, /workspace_subject_id/);
  assert.match(migration, /"user_id" \|\| ':google:' \|\| "id"/);
});

test("account-wide OAuth requests one Workspace grant with account selection", async () => {
  const authorize = await source(
    "app/api/google-accounts/authorize/route.ts",
  );
  assert.match(authorize, /googleWorkspaceTokenParams\(\)/);
  assert.match(authorize, /connectionSubjectForGoogleAccount/);
  assert.match(authorize, /prompt: "select_account"/);
  assert.doesNotMatch(authorize, /GOOGLE_CLOUD_OAUTH_SCOPES/);
});

test("disconnect and account deletion revoke unified and legacy subjects", async () => {
  const [revoke, deletion] = await Promise.all([
    source("app/api/google-accounts/revoke/route.ts"),
    source("lib/account/delete-account.ts"),
  ]);
  for (const text of [revoke, deletion]) {
    assert.match(text, /connectionSubjectForGoogleAccount/);
    assert.match(text, /connectionSubjectForMailbox/);
    assert.match(text, /revokeToken/);
  }
});

test("Google authored tools expose account selection", async () => {
  for (const path of [
    "agent/tools/list_calendars.ts",
    "agent/tools/list_drive_files.ts",
    "agent/tools/read_google_doc.ts",
    "agent/tools/read_google_slides.ts",
    "agent/tools/search_google_contacts.ts",
  ]) {
    const text = await source(path);
    assert.match(text, /accountId/);
    assert.match(text, /list_google_accounts/);
  }
  const sheets = await source("agent/connections/sheets.ts");
  assert.match(sheets, /listGoogleAccounts/);
  assert.match(sheets, /instanceKey: `sheets:\$\{account\.id\}`/);
});
