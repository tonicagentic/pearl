/** Pure empty-chat overview copy + project navigation contracts (home vs drawer). */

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

/** Home-stack push from Overview — native slide + system back. */
export function overviewProjectHref(projectId: string): string {
  return `/project/${encodeURIComponent(projectId)}`;
}

/** Drawer destination — menu leading, not a back chevron. */
export function drawerProjectHref(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}?from=drawer`;
}

export type BusinessEntryFrom = "overview" | "drawer" | undefined;

/** Home-stack push from Overview/More — native back gesture. */
export function overviewBusinessHref(businessId: string): string {
  return `/business/${encodeURIComponent(businessId)}`;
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

/** Home-stack push from the Goals tab — native slide + system back. */
export function overviewGoalHref(goalId: string): string {
  return `/goal/${encodeURIComponent(goalId)}`;
}

/** Goals-stack push from the drawer list — system back pops to that list. */
export function drawerGoalHref(goalId: string): string {
  return `/goals/${encodeURIComponent(goalId)}`;
}

export function goalReturnHref(
  goalId: string,
  entryFrom: GoalEntryFrom,
): string {
  return entryFrom === "overview"
    ? overviewGoalHref(goalId)
    : drawerGoalHref(goalId);
}

export type SpecialistEntryFrom = "overview" | "drawer" | undefined;

/** Home-stack push from the Agents tab — native slide + system back. */
export function overviewSpecialistHref(slug: string): string {
  return `/specialist/${encodeURIComponent(slug)}`;
}

/** Agents-stack push from the drawer list — system back pops to that list. */
export function drawerSpecialistHref(slug: string): string {
  return `/agents/${encodeURIComponent(slug)}`;
}

/** Home-stack task push from overview — native slide + system back. */
export function overviewTaskHref(taskId: string): string {
  return `/task/${encodeURIComponent(taskId)}`;
}

/** Goals-stack task nested under a goal. */
export function goalTaskHref(taskId: string): string {
  return `/goals/task/${encodeURIComponent(taskId)}`;
}

/** Project-stack task nested under a project. */
export function projectTaskHref(projectId: string, taskId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`;
}

/** Notes hub detail. */
export function drawerNoteHref(noteId: string): string {
  return `/notes/${encodeURIComponent(noteId)}`;
}

/** Home-stack note push from overview. */
export function overviewNoteHref(noteId: string): string {
  return `/note/${encodeURIComponent(noteId)}`;
}

/** Goals-stack note nested under a goal. */
export function goalNoteHref(noteId: string): string {
  return `/goals/note/${encodeURIComponent(noteId)}`;
}

/** Project-stack note nested under a project. */
export function projectNoteHref(projectId: string, noteId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/notes/${encodeURIComponent(noteId)}`;
}

/** Project-stack file editor. */
export function projectFileHref(projectId: string, artifactId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifactId)}`;
}
