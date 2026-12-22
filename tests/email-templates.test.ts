import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import {
  parseChangelogReleases,
  productUpdateItems,
  releasesAfter,
} from "../lib/email/changelog.ts";
import {
  getEmailPreviews,
  renderEmail,
} from "../lib/email/templates.ts";
import { shouldAcknowledgeSupportMessage } from "../lib/email/support-webhook.ts";

const unsubscribe = "{{{RESEND_UNSUBSCRIBE_URL}}}";

test("every email preview has branded HTML and a useful plain-text part", () => {
  const previews = getEmailPreviews();
  assert.ok(previews.length >= 30);

  for (const { label, email } of previews) {
    assert.ok(email.subject.trim(), `${label}: subject`);
    assert.ok(email.preheader.trim(), `${label}: preheader`);
    assert.match(email.html, /<!doctype html>/i, `${label}: document`);
    assert.match(
      email.html,
      /pearl-email-lockup\.png[^>]+alt="Pearl"/,
      `${label}: brand`,
    );
    assert.match(email.html, /support@pearl\.diy/, `${label}: support`);
    assert.match(email.html, /https:\/\/pearl\.diy\/privacy/, `${label}: privacy`);
    assert.match(email.html, /© 2026 Tonic Agentic/, `${label}: copyright`);
    assert.ok(email.text.length > 80, `${label}: plain text`);
    assert.ok(!email.html.includes("<script"), `${label}: scripts forbidden`);

    if (email.category === "transactional") {
      assert.ok(!email.html.includes(unsubscribe), `${label}: no unsubscribe`);
      assert.ok(!email.html.includes("Manage email preferences"), `${label}: no preferences`);
      assert.ok(!email.html.includes("Boulder, Colorado 80302"), `${label}: no postal address`);
    } else {
      assert.ok(email.html.includes(unsubscribe), `${label}: unsubscribe`);
      assert.ok(email.text.includes(unsubscribe), `${label}: text unsubscribe`);
      assert.match(email.html, /Manage email preferences/, `${label}: preferences`);
      assert.match(email.html, /Boulder, Colorado 80302/, `${label}: postal address`);
    }
  }
});

test("editorial emails use publication hierarchy without changing transactional actions", () => {
  const welcome = renderEmail("lifecycle.welcome", {
    name: "Alex",
    appUrl: "https://pearl.diy",
  });
  assert.match(welcome.html, /data-layout="editorial"/);
  assert.match(welcome.html, /class="pearl-deck"/);
  assert.match(welcome.html, /Start a conversation →/);
  assert.match(welcome.text, /Getting started · 1 of 4/);

  const update = renderEmail("product.update", {
    name: "Alex",
    dateLabel: "December 15, 2026",
    intro: "Here are the changes most likely to matter.",
    items: ["A calmer first-run experience.", "Faster mobile chat."],
    changelogUrl: "https://pearl.diy/changelog",
  });
  assert.match(update.html, /data-layout="editorial"/);
  assert.match(update.html, /A calmer first-run experience\.<\/h2>/);
  assert.match(update.text, /Read the full changelog/);

  const passwordReset = renderEmail("auth.password-reset", {
    name: "Alex",
    url: "https://pearl.diy/reset-password",
  });
  assert.match(passwordReset.html, /data-layout="transactional"/);
  assert.match(passwordReset.html, /bgcolor="#0d0d0d"/);
  assert.doesNotMatch(passwordReset.html, /class="pearl-deck"/);
});

test("dynamic template values are escaped and unsafe action URLs fall back", () => {
  const email = renderEmail("monitor.detected", {
    monitorName: `<img src=x onerror="bad">`,
    summary: "A & B",
    resultUrl: "javascript:alert(1)",
  });
  assert.ok(!email.html.includes("<img src=x"));
  assert.match(email.html, /&lt;img src=x onerror=&quot;bad&quot;&gt;/);
  assert.match(email.html, /A &amp; B/);
  assert.ok(!email.html.includes("javascript:"));
  assert.match(email.html, /href="https:\/\/pearl\.diy"/);
});

test("security and billing templates keep direct, actionable language", () => {
  const password = renderEmail("account.password-changed", {
    securityUrl: "https://pearl.diy/settings/account",
  });
  assert.match(password.text, /If this was you, no action is needed/);
  assert.match(password.text, /Review account security/);

  const failed = renderEmail("billing.payment-failed", {
    provider: "Stripe",
    billingUrl: "https://pearl.diy/settings/billing",
  });
  assert.match(failed.subject, /needs attention/);
  assert.match(failed.text, /Review billing/);
});

test("support acknowledgement rejects common loops and Pearl senders", () => {
  assert.equal(
    shouldAcknowledgeSupportMessage({
      id: "1",
      from: "Taylor <taylor@example.com>",
      subject: "Need help",
    }),
    true,
  );
  for (const [from, subject] of [
    ["Pearl <support@pearl.diy>", "Re: help"],
    ["mailer-daemon@example.com", "Delivery status notification"],
    ["noreply@example.com", "Automatic reply"],
    ["person@example.com", "Out of office"],
  ]) {
    assert.equal(
      shouldAcknowledgeSupportMessage({ id: "2", from, subject }),
      false,
    );
  }
});

test("changelog selection excludes Unreleased and advances from state", async () => {
  const markdown = await readFile(
    new URL("../CHANGELOG.md", import.meta.url),
    "utf8",
  );
  const releases = parseChangelogReleases(markdown);
  assert.ok(releases.length > 1);
  assert.ok(releases.every((release) => release.version !== "Unreleased"));
  assert.deepEqual(releasesAfter(releases, null), [releases[0]]);
  assert.deepEqual(releasesAfter(releases, releases[0]!.version), []);
  assert.ok(productUpdateItems([releases[0]!]).length > 0);
});

test("critical transitions are wired to send-once alert helpers", async () => {
  const files = await Promise.all(
    [
      "../lib/billing/webhooks.ts",
      "../lib/billing/apple.ts",
      "../app/api/v1/plaid/webhook/route.ts",
      "../app/api/webhooks/parallel/route.ts",
      "../lib/account/delete-account.ts",
      "../agent/hooks/mobile-push.ts",
    ].map((path) => readFile(new URL(path, import.meta.url), "utf8")),
  );
  const joined = files.join("\n");
  for (const template of [
    "billing.payment-failed",
    "billing.subscription-ended",
    "finance.reconnect-required",
    "monitor.detected",
    "account.deleted",
    "automation.finished",
  ]) {
    assert.ok(joined.includes(template), `missing trigger for ${template}`);
  }
  assert.match(joined, /sendUserAlert|runClaimedEmail/);
});
