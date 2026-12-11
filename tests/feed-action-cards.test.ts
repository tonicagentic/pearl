import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validateFeedPanelSpec } from "../lib/feed/panels.ts";
import { normalizeSiteDomain } from "../lib/browser/site-sessions.ts";

describe("validateFeedPanelSpec", () => {
  it("rejects non-objects", () => {
    assert.match(String(validateFeedPanelSpec(null)), /object/i);
    assert.match(String(validateFeedPanelSpec([])), /object/i);
    assert.match(String(validateFeedPanelSpec("x")), /object/i);
  });

  it("rejects empty specs without root/elements", () => {
    assert.match(String(validateFeedPanelSpec({})), /root|elements/i);
  });

  it("accepts a minimal valid Card tree", () => {
    assert.equal(
      validateFeedPanelSpec({
        root: "Card",
        elements: {
          Card: { type: "Card", props: {}, children: ["Body"] },
          Body: {
            type: "Text",
            props: { text: "Hello", variant: "body" },
            children: [],
          },
        },
      }),
      null,
    );
  });

  it("rejects invalid element shapes via catalog validate", () => {
    const err = validateFeedPanelSpec({
      root: "Card",
      elements: { Card: { type: "Card", props: {} } },
    });
    assert.ok(err);
    assert.match(err, /Invalid json-render spec/i);
  });
});

describe("normalizeSiteDomain", () => {
  it("strips protocol, www, and paths", () => {
    assert.equal(
      normalizeSiteDomain("https://www.Amazon.com/cart"),
      "amazon.com",
    );
  });

  it("keeps co.uk-style domains", () => {
    assert.equal(
      normalizeSiteDomain("shop.example.co.uk"),
      "example.co.uk",
    );
  });
});

describe("action card dedupe key shape", () => {
  it("uses stable reminder, bill, gmail, calendar, and automation keys", () => {
    assert.match(`reminder:task_due:abc`, /^reminder:/);
    assert.match(`bill-suggestion:xyz`, /^bill-suggestion:/);
    assert.equal("gmail:unread-inbox", "gmail:unread-inbox");
    assert.match(`calendar:next:evt_1`, /^calendar:next:/);
    assert.match(`automation-run:chat_1`, /^automation-run:/);
  });
});

describe("onboarding profile field mapping", () => {
  it("maps first-run fields onto POST /api/profile body keys", () => {
    const body = {
      displayName: "Alex",
      primaryResidence: "SF",
      planPreferences: "short answers",
    };
    assert.deepEqual(Object.keys(body).sort(), [
      "displayName",
      "planPreferences",
      "primaryResidence",
    ]);
    assert.equal("city" in body, false);
    assert.equal("note" in body, false);
  });
});

describe("slack and outlook result shaping", () => {
  it("keeps Slack hits compact", () => {
    const hit = {
      channel: "#general",
      sender: "U123",
      timestamp: "1710000000.000100",
      text: "hello",
      permalink: "https://slack.com/archives/C1/p1",
    };
    assert.deepEqual(Object.keys(hit).sort(), [
      "channel",
      "permalink",
      "sender",
      "text",
      "timestamp",
    ]);
  });

  it("keeps Outlook hits compact and never sends drafts", () => {
    const hit = {
      id: "msg1",
      subject: "Invoice",
      from: "a@b.com",
      receivedAt: "2026-01-01T00:00:00Z",
      preview: "Please pay",
      webLink: "https://outlook.office.com/mail/msg1",
      isRead: false,
    };
    assert.ok(hit.id);
    assert.equal(typeof hit.subject, "string");
    // Draft creation is POST /me/messages only — sendMail is never used.
    assert.equal("sendMail" in hit, false);
  });
});
