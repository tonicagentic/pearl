import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { briefTopics } from "../agent/instructions/lib/brief.ts";
import {
  isTrackedArea,
  itemsToCopy,
  sourceIdsOf,
  summarizeOccurrences,
} from "../lib/responsibilities/summary.ts";
import { upcomingResponsibilities } from "../lib/responsibilities/upcoming.ts";
import { addCalendarDays } from "../lib/lists/schedule.ts";
import { shouldShowWhatsNew } from "../mobile/src/whats-new.ts";

describe("responsibility evidence", () => {
  it("keeps seeded areas and Inbox off the workspace", () => {
    assert.equal(isTrackedArea({ trackedAt: null, name: "Health" }), false);
    assert.equal(isTrackedArea({ trackedAt: new Date(), name: "Inbox" }), false);
    assert.equal(isTrackedArea({ trackedAt: new Date(), name: "Apartment" }), true);
  });

  it("shows the latest completion note and the open task", () => {
    const summary = summarizeOccurrences([
      {
        id: "open",
        status: "open",
        resolvedAt: null,
        completionNote: null,
        listOccurrence: "2024-04-15",
        dueDate: "2024-04-15",
      },
      {
        id: "older",
        status: "resolved",
        resolvedAt: new Date("2024-02-15T18:00:00.000Z"),
        completionNote: "picked up, 30 days",
        listOccurrence: "2024-02-15",
        dueDate: "2024-02-15",
      },
      {
        id: "newer",
        status: "resolved",
        resolvedAt: new Date("2024-03-15T18:00:00.000Z"),
        completionNote: "shipped 4",
        listOccurrence: "2024-03-15",
        dueDate: "2024-03-15",
      },
    ]);
    assert.equal(summary.openIssueId, "open");
    assert.equal(summary.lastDoneNote, "shipped 4");
    assert.equal(summary.lastDoneOn, "2024-03-15");
    assert.equal(summary.recent[0]?.note, "shipped 4");
  });

  it("copies only template items that are not already on the task", () => {
    const template = [
      { id: "passport", title: "Passport" },
      { id: "charger", title: "Charger, renamed later" },
    ];
    const copied = itemsToCopy(sourceIdsOf([{ sourceItemId: "passport" }]), template);
    assert.deepEqual(copied.map((item) => item.id), ["charger"]);
  });
});

describe("upcoming responsibilities", () => {
  const today = "2026-12-15";

  it("lists each occurrence due in the next 30 days", () => {
    const rows = upcomingResponsibilities(
      [
        {
          id: "rx",
          name: "Renew prescription",
          areaId: "health",
          areaName: "Healthcare",
          cadence: "monthly",
          weekday: null,
          monthDay: 20,
          month: null,
          openIssueId: "task-1",
          openIssueDue: "2026-12-20",
        },
        {
          id: "taxes",
          name: "File taxes",
          areaId: "money",
          areaName: "Finances",
          cadence: "yearly",
          weekday: null,
          monthDay: 15,
          month: 4,
          openIssueId: null,
          openIssueDue: null,
        },
      ],
      today,
    );

    assert.deepEqual(
      rows.map((row) => [row.routineName, row.due, row.openIssueId]),
      [["Renew prescription", "2026-12-20", "task-1"]],
    );
  });

  it("includes a daily routine on every day of the window", () => {
    const rows = upcomingResponsibilities(
      [
        {
          id: "meds",
          name: "Take meds",
          areaId: "health",
          areaName: "Healthcare",
          cadence: "daily",
          weekday: null,
          monthDay: null,
          month: null,
          openIssueId: "today-task",
          openIssueDue: today,
        },
      ],
      today,
    );
    assert.equal(rows.length, 31);
    assert.equal(rows[0]?.due, today);
    assert.equal(rows[0]?.openIssueId, "today-task");
    assert.equal(rows.at(-1)?.due, addCalendarDays(today, 30));
    assert.equal(rows[1]?.openIssueId, null);
  });
});

describe("responsibility cues", () => {
  it("indexes routines and packing, and stays quiet on unrelated turns", () => {
    assert.equal(briefTopics("did I renew my prescription").responsibilities, true);
    assert.equal(briefTopics("what's on the packing list").responsibilities, true);
    assert.equal(briefTopics("when do I file taxes").responsibilities, true);
    assert.equal(briefTopics("rewrite this paragraph").responsibilities, false);
  });

  it("keeps a Responsibilities playbook next to Wiki", () => {
    const playbooks = readFileSync(
      join(import.meta.dirname, "../agent/instructions/lib/playbooks.md"),
      "utf8",
    );
    const responsibilities = playbooks.indexOf("# Responsibilities");
    const wiki = playbooks.indexOf("# Wiki");
    assert.ok(responsibilities >= 0);
    assert.ok(wiki > responsibilities);
    assert.match(playbooks, /list_responsibilities/);
    assert.match(playbooks, /read_responsibility/);
  });
});

describe("what's new", () => {
  it("shows the card once, then stays dismissed", () => {
    assert.equal(shouldShowWhatsNew(null, "23"), true);
    assert.equal(shouldShowWhatsNew("22", "23"), true);
    assert.equal(shouldShowWhatsNew("23", "23"), false);
    assert.equal(shouldShowWhatsNew(" 23 ", "23"), false);
  });
});
