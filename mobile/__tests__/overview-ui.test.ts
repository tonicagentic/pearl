import {
  drawerGoalHref,
  drawerProjectHref,
  firstNameFrom,
  goalReturnHref,
  overviewDateLabel,
  overviewGoalHref,
  overviewGoalsLead,
  overviewGreeting,
  overviewNoteHref,
  overviewProjectHref,
  overviewProjectsLead,
  overviewSpecialistHref,
  overviewTaskHref,
  overviewTasksLead,
  projectNoteHref,
  projectTaskHref,
  projectChromeLeading,
} from "@/src/overview-ui";

describe("Overview home contracts", () => {
  it("greets by time of day and first name", () => {
    expect(firstNameFrom("Alex Rivera")).toBe("Alex");
    expect(firstNameFrom("  ")).toBeNull();
    expect(overviewGreeting(new Date("2026-11-26T09:00:00"), "Alex")).toBe(
      "Good morning, Alex",
    );
    expect(overviewGreeting(new Date("2026-11-26T14:00:00"), null)).toBe(
      "Good afternoon",
    );
    expect(overviewGreeting(new Date("2026-11-26T19:00:00"), "Alex")).toBe(
      "Good evening, Alex",
    );
  });

  it("formats the overview date without a year", () => {
    const label = overviewDateLabel(new Date("2026-11-26T12:00:00"));
    expect(label).toContain("November");
    expect(label).toContain("26");
    expect(label).not.toMatch(/2026/);
  });

  it("builds narrative leads for tasks, goals, and projects", () => {
    expect(overviewTasksLead({ dueToday: 0, inbox: 0 })).toBe(
      "Nothing is due today.",
    );
    expect(overviewTasksLead({ dueToday: 0, inbox: 3 })).toBe(
      "Nothing is due today. 3 tasks are waiting in your inbox.",
    );
    expect(overviewTasksLead({ dueToday: 2, inbox: 1 })).toBe(
      "2 things are due today. 1 task is waiting in your inbox.",
    );
    expect(overviewGoalsLead(0)).toBe("No goals in progress.");
    expect(overviewGoalsLead(1)).toBe("One goal in progress.");
    expect(overviewGoalsLead(3)).toBe("3 goals in progress.");
    expect(overviewProjectsLead(0)).toBe("No projects yet.");
    expect(overviewProjectsLead(1)).toBe("One project.");
    expect(overviewProjectsLead(2)).toBe("2 projects.");
  });

  it("uses the canonical Projects-tab route for overview projects", () => {
    expect(overviewProjectHref("abc 1")).toBe("/projects/abc%201");
  });

  it("opens drawer projects with from=drawer", () => {
    expect(drawerProjectHref("p1")).toBe("/projects/p1?from=drawer");
  });

  it("uses menu leading for drawer entry and system back otherwise", () => {
    expect(projectChromeLeading("drawer")).toBe("drawer");
    expect(projectChromeLeading("overview")).toBe("back");
    expect(projectChromeLeading(undefined)).toBe("back");
  });

  it("uses the canonical Goals-tab route for all goal origins", () => {
    expect(overviewGoalHref("ep 1")).toBe("/goals/ep%201");
    expect(goalReturnHref("ep 1", "overview")).toBe("/goals/ep%201");
  });

  it("pushes drawer goals onto the goals stack", () => {
    expect(drawerGoalHref("ep 1")).toBe("/goals/ep%201");
    expect(goalReturnHref("ep 1", "drawer")).toBe("/goals/ep%201");
    expect(goalReturnHref("ep 1", undefined)).toBe("/goals/ep%201");
  });

  it("uses canonical tab-owned task, note, and agent routes", () => {
    expect(overviewTaskHref("task 1")).toBe("/tasks/task%201");
    expect(projectTaskHref("project", "task 1")).toBe("/tasks/task%201");
    expect(overviewNoteHref("note 1")).toBe("/notes/note%201");
    expect(projectNoteHref("project", "note 1")).toBe("/notes/note%201");
    expect(overviewSpecialistHref("daily planner")).toBe(
      "/agents/daily%20planner",
    );
  });
});
