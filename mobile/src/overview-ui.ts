/** Pure empty-chat overview copy + canonical workspace navigation contracts. */

export type ProjectEntryFrom = "overview" | "drawer" | undefined;

export function firstNameFrom(viewerName: string | null): string | null {
  const trimmed = viewerName?.trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] ?? null;
}

export function overviewGreeting(now: Date, firstName: string | null): string {
  const hour = now.getHours();
  const base =
    hour < 12
      ? "Good morning"
      : hour < 17
        ? "Good afternoon"
        : "Good evening";
  return firstName ? `${base}, ${firstName}` : base;
}

export function overviewDateLabel(now: Date): string {
  return now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function pluralCount(count: number, one: string, many: string): string {
  return count === 1 ? one : many.replace("{n}", String(count));
}

export function overviewTasksLead(input: {
  readonly dueToday: number;
  readonly inbox: number;
}): string {
  const { dueToday: due, inbox } = input;
  if (due === 0) {
    if (inbox === 0) return "Nothing is due today.";
    return `Nothing is due today. ${pluralCount(
      inbox,
      "1 task is waiting in your inbox.",
      "{n} tasks are waiting in your inbox.",
    )}`;
  }
  const dueLine = pluralCount(
    due,
    "1 thing is due today.",
    "{n} things are due today.",
  );
  if (inbox === 0) return dueLine;
  return `${dueLine} ${pluralCount(
    inbox,
    "1 task is waiting in your inbox.",
    "{n} tasks are waiting in your inbox.",
  )}`;
}

export function overviewGoalsLead(activeCount: number): string {
  if (activeCount === 0) return "No goals in progress.";
  return pluralCount(
    activeCount,
    "One goal in progress.",
    "{n} goals in progress.",
  );
}

export function overviewProjectsLead(projectCount: number): string {
  if (projectCount === 0) return "No projects yet.";
  return pluralCount(projectCount, "One project.", "{n} projects.");
}

/** Canonical project detail owned by the Projects tab. */
export function overviewProjectHref(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/** Drawer destination — menu leading, not a back chevron. */
export function drawerProjectHref(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}?from=drawer`;
}

export type BusinessEntryFrom = "overview" | "drawer" | undefined;

/** Canonical business detail owned by the Workspace tab. */
export function overviewBusinessHref(businessId: string): string {
  return `/businesses/${encodeURIComponent(businessId)}`;
}

/** Drawer destination route. */
export function drawerBusinessHref(businessId: string): string {
  return `/businesses/${encodeURIComponent(businessId)}?from=drawer`;
}

export function businessChromeLeading(
  entryFrom: BusinessEntryFrom,
): "drawer" | "back" {
  return entryFrom === "drawer" ? "drawer" : "back";
}

/**
 * Overview/home-stack and Projects-hub pushes use system back.
 * Drawer jumps use the hamburger so they do not look like a stack push.
 */
export function projectChromeLeading(
  entryFrom: ProjectEntryFrom,
): "drawer" | "back" {
  return entryFrom === "drawer" ? "drawer" : "back";
}

export type GoalEntryFrom = "overview" | "drawer" | undefined;

/** Canonical goal detail owned by Workspace. */
export function overviewGoalHref(goalId: string): string {
  return `/goals/${encodeURIComponent(goalId)}`;
}

/** Workspace Goals push — system back pops to the Goals list. */
export function drawerGoalHref(goalId: string): string {
  return `/goals/${encodeURIComponent(goalId)}`;
}

export function goalReturnHref(
  goalId: string,
  _entryFrom: GoalEntryFrom,
): string {
  return drawerGoalHref(goalId);
}

export type SpecialistEntryFrom = "overview" | "drawer" | undefined;

/** Canonical agent detail owned by the Workspace tab. */
export function overviewSpecialistHref(slug: string): string {
  return `/agents/${encodeURIComponent(slug)}`;
}

/** Agents-stack push from the drawer list — system back pops to that list. */
export function drawerSpecialistHref(slug: string): string {
  return `/agents/${encodeURIComponent(slug)}`;
}

/** Canonical task detail owned by Workspace. */
export function overviewTaskHref(taskId: string): string {
  return `/tasks/${encodeURIComponent(taskId)}`;
}

/** Goals-stack task nested under a goal. */
export function goalTaskHref(taskId: string): string {
  return overviewTaskHref(taskId);
}

/** Project-stack task nested under a project. */
export function projectTaskHref(_projectId: string, taskId: string): string {
  return overviewTaskHref(taskId);
}

/** Notes hub detail. */
export function drawerNoteHref(noteId: string): string {
  return `/notes/${encodeURIComponent(noteId)}`;
}

/** Canonical note detail owned by the Workspace tab. */
export function overviewNoteHref(noteId: string): string {
  return drawerNoteHref(noteId);
}

/** Goals-stack note nested under a goal. */
export function goalNoteHref(noteId: string): string {
  return drawerNoteHref(noteId);
}

/** Project-stack note nested under a project. */
export function projectNoteHref(_projectId: string, noteId: string): string {
  return drawerNoteHref(noteId);
}

/** Project-stack file editor. */
export function projectFileHref(projectId: string, artifactId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifactId)}`;
}
