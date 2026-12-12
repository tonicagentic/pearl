import test from "node:test";
import assert from "node:assert/strict";

import {
  CALENDAR_OAUTH_SCOPES,
  DRIVE_OAUTH_SCOPES,
  connectionTokenParams,
} from "../lib/connections/oauth-scopes.ts";
import { capabilitiesForConnection } from "../lib/plugins/capabilities.ts";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  updateCalendarEvent,
} from "../lib/agent/calendar-api.ts";
import {
  appleCalendarSyncPayloadSchema,
  appleContactsSyncPayloadSchema,
  appleRemindersSyncPayloadSchema,
} from "../lib/apple-sync/store.ts";
import {
  classifyPearlHeuristic,
  waitingLabelForText,
} from "../lib/pearl-lane.ts";
import { buildMemorySummary } from "../lib/memory/profile-document.ts";
import { getPlaidRedirectUri } from "../lib/finance/plaid.ts";
import { GET as getAasa } from "../app/.well-known/apple-app-site-association/route.ts";

test("Google Calendar and Drive OAuth scopes include write/read params", () => {
  assert.ok(
    CALENDAR_OAUTH_SCOPES.includes(
      "https://www.googleapis.com/auth/calendar.readonly",
    ),
  );
  assert.ok(
    CALENDAR_OAUTH_SCOPES.includes(
      "https://www.googleapis.com/auth/calendar.events",
    ),
  );
  assert.deepEqual(DRIVE_OAUTH_SCOPES, [
    "https://www.googleapis.com/auth/drive.readonly",
  ]);

  assert.deepEqual(
    connectionTokenParams("calendar")?.scopes,
    [...CALENDAR_OAUTH_SCOPES],
  );
  assert.deepEqual(
    connectionTokenParams("drive")?.scopes,
    [...DRIVE_OAUTH_SCOPES],
  );
});

test("Google Calendar capability summary lists event creation under needsApproval", () => {
  const caps = capabilitiesForConnection("calendar");
  assert.ok(caps);
  assert.ok(
    caps.needsApproval.some((line) =>
      line.toLowerCase().includes("create calendar events"),
    ),
  );
});

test("Google Calendar REST write helpers send expected requests", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    if (init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response(
      JSON.stringify({
        id: "evt_123",
        summary: "Dentist",
        start: { dateTime: "2026-12-12T10:00:00Z" },
        end: { dateTime: "2026-12-12T11:00:00Z" },
        htmlLink: "https://calendar.google.com/event?eid=123",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const created = await createCalendarEvent("tok_test", {
      summary: "Dentist",
      start: "2026-12-12T10:00:00Z",
      end: "2026-12-12T11:00:00Z",
      attendees: ["alex@example.com"],
    });
    assert.equal(created.id, "evt_123");
    assert.equal(calls[0].method, "POST");
    assert.ok(
      calls[0].url.includes("/calendars/primary/events"),
      `unexpected url ${calls[0].url}`,
    );

    const updated = await updateCalendarEvent("tok_test", {
      eventId: "evt_123",
      summary: "Dentist (rescheduled)",
    });
    assert.equal(updated.id, "evt_123");
    assert.equal(calls[1].method, "PATCH");
    assert.ok(calls[1].url.endsWith("/calendars/primary/events/evt_123"));

    await deleteCalendarEvent("tok_test", { eventId: "evt_123" });
    assert.equal(calls[2].method, "DELETE");
    assert.ok(calls[2].url.endsWith("/calendars/primary/events/evt_123"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Apple sync Zod payload schemas validate valid inputs and reject bad ones", () => {
  const cal = appleCalendarSyncPayloadSchema.parse({
    selectedSourceIds: ["cal-1"],
    events: [
      {
        externalId: "ev-1",
        calendarId: "cal-1",
        calendarTitle: "Home",
        title: "Flight to SFO",
        startAt: "2026-12-15T18:00:00.000Z",
        endAt: "2026-12-15T21:00:00.000Z",
        allDay: false,
      },
    ],
  });
  assert.equal(cal.events.length, 1);

  const rem = appleRemindersSyncPayloadSchema.parse({
    selectedSourceIds: ["list-1"],
    reminders: [
      {
        externalId: "rem-1",
        listId: "list-1",
        listTitle: "Groceries",
        title: "Buy oat milk",
        completed: false,
        priority: 1,
      },
    ],
  });
  assert.equal(rem.reminders[0].title, "Buy oat milk");

  const contacts = appleContactsSyncPayloadSchema.parse({
    contacts: [
      {
        externalId: "c-1",
        fullName: "Jane Doe",
        emails: ["jane@example.com"],
        phones: ["+15551234567"],
      },
    ],
  });
  assert.equal(contacts.contacts[0].fullName, "Jane Doe");

  assert.throws(() =>
    appleCalendarSyncPayloadSchema.parse({
      events: [{ externalId: "", calendarId: "c1", title: "Bad", startAt: "not-a-date", endAt: "not-a-date" }],
    }),
  );
});

test("Pearl lane routing recognizes Apple Reminders and Contacts asks", () => {
  assert.equal(
    classifyPearlHeuristic("Check my Apple Reminders for today"),
    "tools",
  );
  assert.equal(
    classifyPearlHeuristic("Look up Sarah's phone number in my contacts"),
    "tools",
  );
  assert.equal(
    waitingLabelForText("Check my Apple Reminders"),
    "Checking your reminders",
  );
  assert.equal(
    waitingLabelForText("Find Alex's phone number in contacts"),
    "Searching your contacts",
  );
});

test("Memory summary computes counts, recall percentage, and highlights", () => {
  const empty = buildMemorySummary([], 0, 4000);
  assert.equal(empty.entryCount, 0);
  assert.equal(empty.recallPercent, 0);
  assert.equal(empty.highlights.length, 0);

  const summary = buildMemorySummary(
    [
      { index: 0, text: "Prefers morning meetings before 11am" },
      { index: 1, text: "Lives in San Francisco" },
    ],
    200,
    4000,
  );
  assert.equal(summary.entryCount, 2);
  assert.equal(summary.recallPercent, 5);
  assert.deepEqual(summary.highlights, [
    "Lives in San Francisco",
    "Prefers morning meetings before 11am",
  ]);
  assert.ok(summary.overview.includes("2 saved facts"));
});

test("AASA serves Plaid OAuth applinks and webcredentials when APPLE_TEAM_ID is set", async () => {
  const prevTeam = process.env.APPLE_TEAM_ID;
  const prevRedirect = process.env.PLAID_REDIRECT_URI;
  process.env.APPLE_TEAM_ID = "5829T4LMH6";
  process.env.PLAID_REDIRECT_URI = "https://pearl.diy/plaid-oauth";

  try {
    assert.equal(getPlaidRedirectUri(), "https://pearl.diy/plaid-oauth");
    const response = getAasa();
    const json = await response.json();
    assert.ok(
      json.webcredentials.apps.includes("5829T4LMH6.com.tonicagentic.pearl"),
    );
    assert.ok(
      json.applinks.details[0].appIDs.includes(
        "5829T4LMH6.com.tonicagentic.pearl",
      ),
    );
    assert.ok(
      json.applinks.details[0].components.some(
        (c) => c["/"] === "/plaid-oauth",
      ),
    );
  } finally {
    if (prevTeam === undefined) delete process.env.APPLE_TEAM_ID;
    else process.env.APPLE_TEAM_ID = prevTeam;
    if (prevRedirect === undefined) delete process.env.PLAID_REDIRECT_URI;
    else process.env.PLAID_REDIRECT_URI = prevRedirect;
  }
});
