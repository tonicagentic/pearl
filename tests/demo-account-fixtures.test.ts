import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEMO_ACCOUNT_IDS,
  DEMO_ACCOUNT_LIST,
} from "../lib/demo/account-fixtures.ts";
import {
  demoAccountSwitcherEnabled,
  demoFixturesEnabled,
  demoFixtureToken,
  fixtureFromDemoToken,
} from "../lib/demo/integration-fixtures.ts";
import {
  DEMO_ACCOUNT_QUICK_FIXTURES,
  toDemoAccountQuickFixture,
} from "../evals/quick-chat/fixtures/personas.ts";
import { DEMO_PROFILE_QUICK_SCENARIOS } from "../evals/quick-chat/demo-profile-scenarios.ts";
import {
  demoReturnRecordSchema,
  isVerifiedDemoOperator,
} from "../lib/auth/demo-switcher.ts";

const HERO_IDS = new Set([
  "photographer",
  "restaurateur",
  "therapist",
  "musician",
  "brand-owner",
]);

describe("canonical demo account fixtures", () => {
  it("defines 15 unique, structurally complete profiles", () => {
    assert.equal(DEMO_ACCOUNT_LIST.length, 15);
    assert.equal(new Set(DEMO_ACCOUNT_IDS).size, 15);
    assert.equal(
      new Set(DEMO_ACCOUNT_LIST.map((item) => item.identity.email)).size,
      15,
    );

    for (const fixture of DEMO_ACCOUNT_LIST) {
      assert.ok(fixture.goals.length >= 2 && fixture.goals.length <= 3);
      assert.ok(fixture.issues.length >= 3 && fixture.issues.length <= 4);
      assert.ok(fixture.issues.some((issue) => issue.overdue));
      assert.ok(fixture.issues.some((issue) => issue.state === "dormant"));
      assert.ok(
        fixture.issues.some(
          (issue) => issue.state === "active" && !issue.overdue,
        ),
      );
      assert.ok(fixture.calendar.length >= 2);
      const [first, ...others] = fixture.calendar;
      assert.ok(
        others.some(
          (event) => first.start < event.end && event.start < first.end,
        ),
        `${fixture.id} needs a calendar conflict`,
      );
      assert.equal(fixture.bearings.issueIds.length, 3);
      for (const id of fixture.bearings.issueIds) {
        assert.ok(fixture.issues.some((issue) => issue.id === id));
      }
      assert.ok(fixture.capture.input);
      assert.ok(fixture.capture.result.title);
      assert.ok(fixture.continuity.promise);
      assert.match(fixture.continuity.followUpAt, /^202[67]-/);
    }
  });

  it("gives every hero grounded full-surface texture", () => {
    for (const fixture of DEMO_ACCOUNT_LIST.filter((item) =>
      HERO_IDS.has(item.id),
    )) {
      assert.equal(fixture.tier, "hero");
      assert.ok(fixture.memories.length >= 2);
      assert.match(fixture.correction, /actually/i);
      assert.ok(fixture.automations.some((item) => item.lastRun === "acted"));
      assert.ok(fixture.automations.some((item) => item.lastRun === "quiet"));
      assert.ok(fixture.responsibilities.length > 0);
      assert.ok(fixture.wikiPages.length > 0);
      assert.ok(
        fixture.wikiPages.some((page) =>
          /\b2026-\d{2}-\d{2}\b/.test(page.markdown),
        ),
      );
      assert.ok(fixture.integrations.length > 0);
      assert.ok(fixture.finance);
    }
  });

  it("keeps the photographer money moment exact", () => {
    const finance = DEMO_ACCOUNT_LIST.find(
      (item) => item.id === "photographer",
    )?.finance;
    assert.ok(finance);
    assert.equal(finance.outstandingCents, 420_000);
    assert.equal(finance.monthlyBillsRemainingCents, 78_000);
    assert.equal(finance.cashBufferMonths, 2.1);
    assert.equal(
      finance.bills.reduce((sum, bill) => sum + bill.amountCents, 0),
      finance.monthlyBillsRemainingCents,
    );
  });
});

describe("demo integration safety gate", () => {
  it("requires a second explicit opt-in in production", () => {
    assert.equal(demoFixturesEnabled({}), false);
    assert.equal(
      demoFixturesEnabled({
        PEARL_DEMO_FIXTURES: "1",
        NODE_ENV: "development",
      }),
      true,
    );
    assert.equal(
      demoFixturesEnabled({
        PEARL_DEMO_FIXTURES: "1",
        VERCEL_ENV: "production",
      }),
      false,
    );
    assert.equal(
      demoFixturesEnabled({
        PEARL_DEMO_FIXTURES: "1",
        NODE_ENV: "production",
      }),
      false,
    );
    assert.equal(
      demoFixturesEnabled({
        PEARL_DEMO_FIXTURES: "1",
        PEARL_DEMO_FIXTURES_ALLOW_PRODUCTION: "1",
        VERCEL_ENV: "production",
      }),
      true,
    );
  });

  it("allows the account switcher to be enabled separately", () => {
    assert.equal(demoAccountSwitcherEnabled({}), false);
    assert.equal(
      demoAccountSwitcherEnabled({
        PEARL_DEMO_ACCOUNT_SWITCHER: "1",
        VERCEL_ENV: "production",
      }),
      true,
    );
  });

  it("resolves only canonical fixture tokens", () => {
    assert.equal(
      fixtureFromDemoToken(demoFixtureToken("photographer"))?.id,
      "photographer",
    );
    assert.equal(fixtureFromDemoToken("pearl-demo-fixture:not-real"), null);
    assert.equal(fixtureFromDemoToken("anything-else"), null);
  });
});

describe("demo switch authorization", () => {
  it("requires a verified, exact tonicagentic.com account", () => {
    assert.equal(
      isVerifiedDemoOperator({
        email: "alex@tonicagentic.com",
        emailVerified: true,
      }),
      true,
    );
    assert.equal(
      isVerifiedDemoOperator({
        email: "alex@tonicagentic.com",
        emailVerified: false,
      }),
      false,
    );
    assert.equal(
      isVerifiedDemoOperator({
        email: "alex@eviltonicagentic.com",
        emailVerified: true,
      }),
      false,
    );
    assert.equal(
      isVerifiedDemoOperator({
        email: "alex@tonicagentic.com.evil.example",
        emailVerified: true,
      }),
      false,
    );
    assert.equal(
      isVerifiedDemoOperator({
        email: "guest@tonicagentic.com",
        emailVerified: true,
        isAnonymous: true,
      }),
      false,
    );
  });

  it("binds return records to both source and target sessions", () => {
    assert.equal(
      demoReturnRecordSchema.safeParse({
        sourceSessionToken: "source-token",
        sourceSessionId: "source-session",
        sourceUserId: "source-user",
        targetSessionToken: "target-token",
        targetSessionId: "target-session",
        targetUserId: "target-user",
      }).success,
      true,
    );
    assert.equal(
      demoReturnRecordSchema.safeParse({
        sourceSessionToken: "source-token",
        targetSessionToken: "target-token",
      }).success,
      false,
    );
  });
});

describe("demo quick-chat mapping", () => {
  it("maps all 15 profiles and three core-flow turns", () => {
    assert.equal(Object.keys(DEMO_ACCOUNT_QUICK_FIXTURES).length, 15);
    assert.equal(DEMO_PROFILE_QUICK_SCENARIOS.length, 15);
    for (const fixture of DEMO_ACCOUNT_LIST) {
      const mapped = toDemoAccountQuickFixture(fixture);
      assert.equal(mapped.profile?.name, fixture.identity.displayName);
      assert.equal(mapped.goals?.length, fixture.goals.length);
      assert.equal(mapped.issues?.length, fixture.issues.length);
      assert.equal(mapped.calendarEvents?.length, fixture.calendar.length);
      const scenario = DEMO_PROFILE_QUICK_SCENARIOS.find(
        (item) => item.id === `demo-profiles/${fixture.id}`,
      );
      assert.ok(scenario);
      assert.equal(scenario.turns.length, 3);
      assert.equal(scenario.turns[2]?.newSession, true);
    }
  });
});
