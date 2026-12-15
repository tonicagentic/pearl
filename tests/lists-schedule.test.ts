import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  dayOfMonthFromIso,
  formatRoutineSchedule,
  formatScheduleSummary,
  isScheduleDue,
  nextOccurrenceOnOrAfter,
  occurrenceDueDate,
  shouldSkipSpawnItem,
  todayInTimeZone,
  weekdayInTimeZone,
} from "../lib/lists/schedule.ts";

describe("list schedule helpers", () => {
  it("formats today in America/Los_Angeles as YYYY-MM-DD", () => {
    // 2024-01-15 10:00 UTC → still Jan 15 in Pacific (PST, UTC-8)
    const noonUtc = new Date("2024-01-15T18:00:00.000Z");
    assert.equal(todayInTimeZone("America/Los_Angeles", noonUtc), "2024-01-15");

    // 2024-01-16 07:00 UTC → Jan 15 evening Pacific
    const lateUtc = new Date("2024-01-16T07:00:00.000Z");
    assert.equal(todayInTimeZone("America/Los_Angeles", lateUtc), "2024-01-15");
  });

  it("reports weekday in America/Los_Angeles", () => {
    // Monday Jan 15 2024 12:00 Pacific = 20:00 UTC
    const monday = new Date("2024-01-15T20:00:00.000Z");
    assert.equal(weekdayInTimeZone("America/Los_Angeles", monday), 1);

    // Sunday Jan 14 2024 12:00 Pacific = 20:00 UTC
    const sunday = new Date("2024-01-14T20:00:00.000Z");
    assert.equal(weekdayInTimeZone("America/Los_Angeles", sunday), 0);
  });

  it("parses day of month from ISO dates", () => {
    assert.equal(dayOfMonthFromIso("2024-02-01"), 1);
    assert.equal(dayOfMonthFromIso("2024-02-28"), 28);
  });

  it("never matches manual lists", () => {
    assert.equal(
      isScheduleDue(
        { cadence: null, weekday: null, monthDay: null },
        "2024-01-15",
        1,
      ),
      false,
    );
  });

  it("matches daily every day", () => {
    assert.equal(
      isScheduleDue(
        { cadence: "daily", weekday: null, monthDay: null },
        "2024-01-15",
        1,
      ),
      true,
    );
  });

  it("matches weekly only on the configured weekday", () => {
    const sunday = { cadence: "weekly" as const, weekday: 0, monthDay: null };
    assert.equal(isScheduleDue(sunday, "2024-01-14", 0), true);
    assert.equal(isScheduleDue(sunday, "2024-01-15", 1), false);
  });

  it("matches monthly only on the configured day (1–28)", () => {
    const first = { cadence: "monthly" as const, weekday: null, monthDay: 1 };
    assert.equal(isScheduleDue(first, "2024-02-01", 4), true);
    assert.equal(isScheduleDue(first, "2024-02-02", 5), false);

    const invalid = {
      cadence: "monthly" as const,
      weekday: null,
      monthDay: 31,
    };
    assert.equal(isScheduleDue(invalid, "2024-01-31", 3), false);
  });

  it("skips items with an open list issue or the same occurrence", () => {
    const open = new Set(["a"]);
    const spawned = new Set(["b"]);
    assert.equal(shouldSkipSpawnItem("a", open, spawned), true);
    assert.equal(shouldSkipSpawnItem("b", open, spawned), true);
    assert.equal(shouldSkipSpawnItem("c", open, spawned), false);
  });

  it("summarizes schedules for the UI", () => {
    assert.equal(
      formatScheduleSummary({ cadence: null, weekday: null, monthDay: null }),
      "Manual",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "daily",
        weekday: null,
        monthDay: null,
      }),
      "Every day",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "weekly",
        weekday: 0,
        monthDay: null,
      }),
      "Every Sunday",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "monthly",
        weekday: null,
        monthDay: 1,
      }),
      "Monthly on the 1st",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "monthly",
        weekday: null,
        monthDay: 22,
      }),
      "Monthly on the 22nd",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "quarterly",
        weekday: null,
        monthDay: 15,
        month: 1,
      }),
      "Every 3 months on the 15th, starting in January",
    );
    assert.equal(
      formatScheduleSummary({
        cadence: "yearly",
        weekday: null,
        monthDay: 15,
        month: 4,
      }),
      "Yearly on April 15",
    );
  });

  it("opens a lead window without moving the due date", () => {
    const monthly = {
      cadence: "monthly" as const,
      weekday: null,
      monthDay: 15,
    };
    assert.equal(occurrenceDueDate(monthly, "2024-03-01", 7, "2024-03-01"), null);
    assert.equal(occurrenceDueDate(monthly, "2024-03-08", 7, "2024-03-01"), "2024-03-15");
    assert.equal(occurrenceDueDate(monthly, "2024-03-10", 7, "2024-03-01"), "2024-03-15");
    assert.equal(occurrenceDueDate(monthly, "2024-03-15", 7, "2024-03-01"), "2024-03-15");
    assert.equal(occurrenceDueDate(monthly, "2024-03-20", 7, "2024-03-01"), "2024-03-15");
    assert.equal(occurrenceDueDate(monthly, "2024-04-08", 7, "2024-03-01"), "2024-04-15");
  });

  it("does not backfill a due date from before the routine existed", () => {
    const monthly = {
      cadence: "monthly" as const,
      weekday: null,
      monthDay: 15,
    };
    assert.equal(occurrenceDueDate(monthly, "2024-03-20", 0, "2024-03-20"), null);
    assert.equal(nextOccurrenceOnOrAfter(monthly, "2024-03-20"), "2024-04-15");
  });

  it("opens yearly and quarterly dates inside the lead window", () => {
    const taxes = {
      cadence: "yearly" as const,
      weekday: null,
      monthDay: 15,
      month: 4,
    };
    assert.equal(occurrenceDueDate(taxes, "2024-03-01", 45, "2024-01-01"), "2024-04-15");
    assert.equal(occurrenceDueDate(taxes, "2024-02-01", 45, "2024-01-01"), null);

    const quarterly = {
      cadence: "quarterly" as const,
      weekday: null,
      monthDay: 1,
      month: 1,
    };
    assert.equal(occurrenceDueDate(quarterly, "2024-03-20", 14, "2024-01-01"), "2024-04-01");
    assert.equal(nextOccurrenceOnOrAfter(quarterly, "2024-04-02"), "2024-07-01");
  });

  it("shows a weekly routine a couple of days ahead", () => {
    const friday = {
      cadence: "weekly" as const,
      weekday: 5,
      monthDay: null,
    };
    assert.equal(occurrenceDueDate(friday, "2024-01-17", 2, "2024-01-01"), "2024-01-19");
    assert.equal(
      formatRoutineSchedule(friday, 2),
      "Every Friday, 2 days ahead",
    );
  });
});

describe("task list migration", () => {
  it("ships migration 0039 and a journal entry", () => {
    const root = join(import.meta.dirname, "..");
    const sql = readFileSync(
      join(root, "lib/db/migrations/0039_task_lists.sql"),
      "utf8",
    );
    assert.match(sql, /CREATE TABLE "task_list"/);
    assert.match(sql, /CREATE TABLE "task_list_item"/);
    assert.match(sql, /idx_issue_list_item_occurrence/);

    const journal = JSON.parse(
      readFileSync(join(root, "lib/db/migrations/meta/_journal.json"), "utf8"),
    ) as { entries: readonly { tag: string }[] };
    assert.ok(
      journal.entries.some((entry) => entry.tag === "0039_task_lists"),
      "journal missing 0039_task_lists",
    );
  });

  it("ships migration 0091 for responsibilities", () => {
    const root = join(import.meta.dirname, "..");
    const sql = readFileSync(
      join(root, "lib/db/migrations/0091_responsibilities.sql"),
      "utf8",
    );
    assert.match(sql, /tracked_at/);
    assert.match(sql, /issue_checklist_item/);
    assert.match(sql, /completion_note/);
    assert.match(sql, /idx_issue_list_occurrence_bundle/);

    const journal = JSON.parse(
      readFileSync(join(root, "lib/db/migrations/meta/_journal.json"), "utf8"),
    ) as { entries: readonly { tag: string }[] };
    assert.ok(
      journal.entries.some((entry) => entry.tag === "0091_responsibilities"),
      "journal missing 0091_responsibilities",
    );
  });
});
