import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addCalendarDays,
  classifyReminderUrgency,
  sortDueReminders,
} from "../lib/reminders/due-reminders.ts";

describe("due-reminders helpers", () => {
  it("computes calendar date offsets safely across month/year boundaries", () => {
    assert.equal(addCalendarDays("2026-12-28", 7), "2027-01-04");
    assert.equal(addCalendarDays("2026-02-26", 3), "2026-03-01");
  });

  it("classifies overdue, today, and upcoming dates", () => {
    assert.equal(classifyReminderUrgency("2026-12-10", "2026-12-11"), "overdue");
    assert.equal(classifyReminderUrgency("2026-12-11", "2026-12-11"), "today");
    assert.equal(classifyReminderUrgency("2026-12-15", "2026-12-11"), "upcoming");
  });

  it("sorts overdue before today before upcoming, then earliest date first", () => {
    const sorted = sortDueReminders([
      {
        id: "u2",
        kind: "goal_target",
        urgency: "upcoming",
        title: "Ship beta",
        date: "2026-12-20",
        href: "/goals/1",
        mobileHref: "/goals/1",
        projectId: null,
      },
      {
        id: "t1",
        kind: "task_due",
        urgency: "today",
        title: "Pay invoice",
        date: "2026-12-11",
        href: "/tasks/2",
        mobileHref: "/tasks/2",
        projectId: null,
      },
      {
        id: "o1",
        kind: "task_review",
        urgency: "overdue",
        title: "Check lease renewal",
        date: "2026-12-09",
        href: "/tasks/1",
        mobileHref: "/tasks/1",
        projectId: null,
      },
    ]);

    assert.deepEqual(
      sorted.map((item) => item.id),
      ["o1", "t1", "u2"],
    );
  });
});
