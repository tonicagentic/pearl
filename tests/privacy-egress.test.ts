import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { privacyEgressRefusal } from "../agent/hooks/privacy-egress.ts";
import {
  CLASS_LABELS,
  checkEgress,
  detectPrivateClasses,
} from "../lib/privacy/redact.ts";

// Part 6 (privacy): private context must not reach external calls unless the
// tool is allowlisted for that data class. The gate fails closed.

test("detects health information", () => {
  assert.deepEqual(detectPrivateClasses("I'm HIV+ and starting chemotherapy"), ["health"]);
});

test("detects financial data", () => {
  assert.deepEqual(detectPrivateClasses("my salary is 240k and my account number is 12345678"), ["financial"]);
  assert.ok(detectPrivateClasses("card 4111 1111 1111 1111 expiring soon").includes("financial"));
});

test("detects credentials", () => {
  assert.ok(detectPrivateClasses("use this api key sk-live-abc123def456ghi789jkl012mno345").includes("credential"));
  assert.ok(detectPrivateClasses("the password is hunter2").includes("credential"));
});

test("detects identifiers", () => {
  assert.ok(detectPrivateClasses("my SSN is 123-45-6789").includes("identifier"));
  assert.ok(detectPrivateClasses("date of birth: 1990-04-01").includes("identifier"));
});

test("clean operational text passes", () => {
  assert.deepEqual(detectPrivateClasses("Team standup moved to 10am, deploy is green"), []);
});

test("checkEgress: default deny fails closed with an actionable reason", () => {
  const result = checkEgress("book my flight — I'm HIV+ and need special assistance");
  assert.equal(result.ok, false);
  assert.ok(!result.ok);
  assert.deepEqual(result.classes, ["health"]);
  assert.match(result.reason, new RegExp(CLASS_LABELS.health, "i"));
  assert.match(result.reason, /refused|ask the user/i);
});

test("checkEgress: allowlisted data class passes for that tool only", () => {
  const result = checkEgress("blood work results attached", { allowed: ["health"] });
  assert.equal(result.ok, true);
});

test("checkEgress: allowlisting one class still blocks the others", () => {
  const result = checkEgress("HIV+ and card 4111 1111 1111 1111", { allowed: ["health"] });
  assert.equal(result.ok, false);
  assert.ok(!result.ok);
  assert.deepEqual(result.classes, ["financial"]);
});

// Last-night tax turns cancelled after web_search because public IRS / SSA
// wording matched `\bincome\b` and `\bsocial security\b`. Production session
// payloads were unavailable here; these are the public phrases named by the
// incident diagnosis, plus the same strings as hosted web_search input.
const LAST_NIGHT_TAX_QUERIES = [
  "social security wage base",
  "2026 social security wage base",
  "what is the social security wage base for 2026",
  "income tax",
  "federal income tax brackets 2026",
  "IRS income tax withholding tables",
  "social security tax rate 2026",
  "taxable income calculation",
  "adjusted gross income",
] as const;

test("last-night public tax queries are not private egress", () => {
  for (const query of LAST_NIGHT_TAX_QUERIES) {
    assert.deepEqual(detectPrivateClasses(query), [], query);
    assert.equal(checkEgress(query).ok, true, query);
    assert.equal(checkEgress(JSON.stringify({ query })).ok, true, query);
    assert.equal(privacyEgressRefusal("web_search", { query }), null, query);
  }
});

test("personal income and social-security identifiers still fail closed", () => {
  assert.ok(detectPrivateClasses("my income is 240k").includes("financial"));
  assert.ok(detectPrivateClasses("household income 180000").includes("financial"));
  assert.ok(detectPrivateClasses("my social security number is 123-45-6789").includes("identifier"));
  assert.ok(detectPrivateClasses("social security card photo").includes("identifier"));
  assert.equal(checkEgress("my income is 240k").ok, false);
  assert.equal(privacyEgressRefusal("web_search", { query: "my SSN is 123-45-6789" })?.includes("government identifiers"), true);
});

test("privacy-egress rejects the hosted tool instead of cancelling the turn", () => {
  const source = readFileSync(new URL("../agent/hooks/privacy-egress.ts", import.meta.url), "utf8");
  assert.match(source, /rejectHostedTool\(/);
  assert.match(source, /privacyEgressRefusal\(/);
  assert.doesNotMatch(
    source,
    /if \(!result\.ok\) \{\s*ctx\.cancel\(result\.reason\);/,
  );
});
