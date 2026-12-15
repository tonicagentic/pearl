import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  createArea,
  createIssue,
  ensureDefaultAreas,
  findAreaByName,
  getArea,
  getIssue,
  renameArea,
  resolveIssue,
} from "@/lib/db/issues";
import {
  createTaskList,
  createTaskListItem,
  deleteTaskList,
  deleteTaskListItem,
  getTaskList,
  listTaskLists,
  updateTaskList,
  updateTaskListItem,
  type TaskListWithItems,
} from "@/lib/db/lists";
import {
  area,
  issue,
  issueChecklistItem,
  type IssueChecklistItem,
  type TaskListCadence,
} from "@/lib/db/schema";
import {
  formatRoutineSchedule,
  LISTS_TIME_ZONE,
  nextOccurrenceOnOrAfter,
  occurrenceDueDate,
  todayInTimeZone,
  type ListSchedule,
} from "@/lib/lists/schedule";
import {
  isTrackedArea,
  itemsToCopy,
  sourceIdsOf,
  summarizeOccurrences,
  type OccurrenceSnapshot,
} from "@/lib/responsibilities/summary";

const NOTE_MAX = 2_000;

export type ChecklistInput = {
  readonly id?: string;
  readonly title: string;
  readonly notes?: string | null;
};

export type RoutineInput = {
  readonly id?: string;
  readonly areaId: string;
  readonly name: string;
  readonly cadence: TaskListCadence;
  readonly weekday?: number | null;
  readonly monthDay?: number | null;
  readonly month?: number | null;
  readonly leadDays?: number | null;
  readonly targetCount?: number | null;
  readonly items?: readonly ChecklistInput[];
};

export type TemplateInput = {
  readonly id?: string;
  readonly name: string;
  readonly items?: readonly ChecklistInput[];
};

function scheduleOf(list: TaskListWithItems): ListSchedule {
  return {
    cadence: list.cadence,
    weekday: list.weekday,
    monthDay: list.monthDay,
    month: list.month,
  };
}

function noteOrNull(note: string | null | undefined): string | null {
  if (note === undefined || note === null) return null;
  const trimmed = note.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, NOTE_MAX);
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "code" in error) {
    if ((error as { code?: string }).code === "23505") return true;
  }
  return error instanceof Error && /duplicate key|unique/i.test(error.message);
}

async function inboxAreaId(userId: string): Promise<string> {
  await ensureDefaultAreas(userId);
  const existing = await findAreaByName(userId, "Inbox");
  if (existing) return existing.id;
  const created = await createArea(userId, "Inbox");
  return created.id;
}

async function markAreaTracked(userId: string, areaId: string): Promise<void> {
  const owned = await getArea(userId, areaId);
  if (!owned) throw new Error("Unknown area id.");
  if (owned.name.trim().toLowerCase() === "inbox") {
    throw new Error("Inbox stays the task inbox.");
  }
  if (owned.trackedAt) return;
  await db
    .update(area)
    .set({ trackedAt: new Date() })
    .where(and(eq(area.userId, userId), eq(area.id, areaId)));
}

export async function createTrackedArea(userId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("An area needs a name.");
  if (trimmed.length > 80) throw new Error("Area names must be 80 characters or fewer.");
  if (trimmed.toLowerCase() === "inbox") {
    throw new Error("Inbox stays the task inbox.");
  }

  const existing = await findAreaByName(userId, trimmed);
  if (existing) {
    await markAreaTracked(userId, existing.id);
    const tracked = await getArea(userId, existing.id);
    if (!tracked) throw new Error("Area not found.");
    return tracked;
  }

  try {
    const created = await createArea(userId, trimmed);
    await markAreaTracked(userId, created.id);
    const tracked = await getArea(userId, created.id);
    if (!tracked) throw new Error("Area not found.");
    return tracked;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await findAreaByName(userId, trimmed);
    if (!raced) throw error;
    await markAreaTracked(userId, raced.id);
    const tracked = await getArea(userId, raced.id);
    if (!tracked) throw error;
    return tracked;
  }
}

export async function renameTrackedArea(
  userId: string,
  areaId: string,
  name: string,
) {
  const owned = await getArea(userId, areaId);
  if (!owned || !isTrackedArea(owned)) throw new Error("Area not found.");
  const trimmed = name.trim();
  if (!trimmed) throw new Error("An area needs a name.");
  if (trimmed.length > 80) throw new Error("Area names must be 80 characters or fewer.");
  await renameArea(userId, areaId, trimmed);
  const updated = await getArea(userId, areaId);
  if (!updated) throw new Error("Area not found.");
  return updated;
}

/** Hide the area from Responsibilities. Tasks already filed there stay. */
export async function untrackArea(userId: string, areaId: string): Promise<void> {
  const owned = await getArea(userId, areaId);
  if (!owned || !isTrackedArea(owned)) throw new Error("Area not found.");
  const lists = await listTaskLists(userId);
  for (const list of lists) {
    if (list.kind === "routine" && list.areaId === areaId) {
      await deleteTaskList(userId, list.id);
    }
  }
  await db
    .update(area)
    .set({ trackedAt: null })
    .where(and(eq(area.userId, userId), eq(area.id, areaId)));
}

async function syncItems(
  userId: string,
  listId: string,
  items: readonly ChecklistInput[],
): Promise<void> {
  const list = await getTaskList(userId, listId);
  if (!list) throw new Error("List not found.");
  const keep = new Set<string>();
  for (const [index, item] of items.entries()) {
    const title = item.title.trim();
    if (!title) continue;
    const existing =
      item.id && list.items.some((row) => row.id === item.id) ? item.id : null;
    if (existing) {
      await updateTaskListItem(userId, listId, existing, {
        title,
        notes: item.notes,
        sortIndex: index,
      });
      keep.add(existing);
    } else {
      const created = await createTaskListItem(userId, listId, {
        title,
        notes: item.notes,
        sortIndex: index,
      });
      keep.add(created.id);
    }
  }
  const fresh = await getTaskList(userId, listId);
  for (const row of fresh?.items ?? []) {
    if (!keep.has(row.id)) {
      await deleteTaskListItem(userId, listId, row.id);
    }
  }
}

export async function saveRoutine(userId: string, input: RoutineInput) {
  await markAreaTracked(userId, input.areaId);
  const fields = {
    name: input.name,
    areaId: input.areaId,
    cadence: input.cadence,
    weekday: input.weekday,
    monthDay: input.monthDay,
    month: input.month,
    leadDays: input.leadDays,
    targetCount: input.targetCount,
  };
  const list = input.id
    ? await (async () => {
        const existing = await getTaskList(userId, input.id as string);
        if (!existing || existing.kind !== "routine") {
          throw new Error("Routine not found.");
        }
        return updateTaskList(userId, existing.id, fields);
      })()
    : await createTaskList(userId, { ...fields, kind: "routine" });
  if (input.items) await syncItems(userId, list.id, input.items);
  const saved = await getTaskList(userId, list.id);
  if (!saved) throw new Error("Routine not found.");
  return saved;
}

export async function deleteRoutine(userId: string, listId: string): Promise<void> {
  const existing = await getTaskList(userId, listId);
  if (!existing || existing.kind !== "routine") throw new Error("Routine not found.");
  await deleteTaskList(userId, listId);
}

export async function saveTemplate(userId: string, input: TemplateInput) {
  const list = input.id
    ? await (async () => {
        const existing = await getTaskList(userId, input.id as string);
        if (!existing || existing.kind !== "template") {
          throw new Error("Template not found.");
        }
        return updateTaskList(userId, existing.id, { name: input.name, cadence: null });
      })()
    : await createTaskList(userId, { name: input.name, kind: "template", cadence: null });
  if (input.items) await syncItems(userId, list.id, input.items);
  const saved = await getTaskList(userId, list.id);
  if (!saved) throw new Error("Template not found.");
  return saved;
}

export async function deleteTemplate(userId: string, listId: string): Promise<void> {
  const existing = await getTaskList(userId, listId);
  if (!existing || existing.kind !== "template") throw new Error("Template not found.");
  await deleteTaskList(userId, listId);
}

async function copyChecklist(
  issueId: string,
  items: TaskListWithItems["items"],
): Promise<void> {
  if (items.length === 0) return;
  await db.insert(issueChecklistItem).values(
    items.map((item) => ({
      issueId,
      title: item.title,
      notes: item.notes,
      sortIndex: item.sortIndex,
      sourceItemId: item.id,
    })),
  );
}

async function checkAll(issueId: string): Promise<void> {
  await db
    .update(issueChecklistItem)
    .set({ checkedAt: new Date() })
    .where(
      and(
        eq(issueChecklistItem.issueId, issueId),
        isNull(issueChecklistItem.checkedAt),
      ),
    );
}

async function openBundle(userId: string, listId: string) {
  const [row] = await db
    .select({ id: issue.id })
    .from(issue)
    .where(
      and(
        eq(issue.userId, userId),
        eq(issue.listId, listId),
        eq(issue.status, "open"),
        isNull(issue.listItemId),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function bundleForOccurrence(
  userId: string,
  listId: string,
  occurrence: string,
) {
  const [row] = await db
    .select({ id: issue.id, status: issue.status })
    .from(issue)
    .where(
      and(
        eq(issue.userId, userId),
        eq(issue.listId, listId),
        eq(issue.listOccurrence, occurrence),
        isNull(issue.listItemId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** One task in the routine's area, with the checklist copied onto it. */
export async function spawnRoutine(
  userId: string,
  list: TaskListWithItems,
  occurrenceDate: string,
): Promise<{ created: number; skipped: number; issueId: string | null }> {
  if (list.kind !== "routine") throw new Error("Only a routine can spawn as one task.");
  if (await openBundle(userId, list.id)) {
    return { created: 0, skipped: 1, issueId: null };
  }
  if (await bundleForOccurrence(userId, list.id, occurrenceDate)) {
    return { created: 0, skipped: 1, issueId: null };
  }

  const areaId = list.areaId ?? (await inboxAreaId(userId));
  try {
    const created = await createIssue(userId, {
      title: list.name,
      areaId,
      projectId: list.projectId,
      dueDate: occurrenceDate,
      listId: list.id,
      listOccurrence: occurrenceDate,
    });
    await copyChecklist(created.id, list.items);
    return { created: 1, skipped: 0, issueId: created.id };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { created: 0, skipped: 1, issueId: null };
    }
    throw error;
  }
}

export async function spawnDueRoutinesForUser(
  userId: string,
  now: Date = new Date(),
): Promise<{ lists: number; created: number; skipped: number }> {
  const today = todayInTimeZone(LISTS_TIME_ZONE, now);
  const lists = await listTaskLists(userId);
  let touched = 0;
  let created = 0;
  let skipped = 0;

  for (const list of lists) {
    if (list.kind !== "routine" || !list.cadence) continue;
    const due = occurrenceDueDate(
      scheduleOf(list),
      today,
      list.leadDays,
      todayInTimeZone(LISTS_TIME_ZONE, list.createdAt),
    );
    if (!due) continue;
    const result = await spawnRoutine(userId, list, due);
    touched += 1;
    created += result.created;
    skipped += result.skipped;
  }

  return { lists: touched, created, skipped };
}

export async function markRoutineDone(
  userId: string,
  listId: string,
  note?: string | null,
): Promise<{ issueId: string }> {
  const list = await getTaskList(userId, listId);
  if (!list || list.kind !== "routine") throw new Error("Routine not found.");
  const completionNote = noteOrNull(note);

  const open = await openBundle(userId, listId);
  if (open) {
    await checkAll(open.id);
    await resolveIssue(userId, open.id, undefined, completionNote);
    return { issueId: open.id };
  }

  const today = todayInTimeZone();
  const due =
    occurrenceDueDate(
      scheduleOf(list),
      today,
      list.leadDays,
      todayInTimeZone(LISTS_TIME_ZONE, list.createdAt),
    ) ?? today;
  const existing = await bundleForOccurrence(userId, listId, due);
  if (existing) {
    if (completionNote) {
      await db
        .update(issue)
        .set({ completionNote, updatedAt: new Date() })
        .where(and(eq(issue.userId, userId), eq(issue.id, existing.id)));
    }
    return { issueId: existing.id };
  }

  const areaId = list.areaId ?? (await inboxAreaId(userId));
  const created = await createIssue(userId, {
    title: list.name,
    areaId,
    projectId: list.projectId,
    dueDate: due,
    listId: list.id,
    listOccurrence: due,
  });
  await copyChecklist(created.id, list.items);
  await checkAll(created.id);
  await resolveIssue(userId, created.id, undefined, completionNote);
  return { issueId: created.id };
}

export async function listIssueChecklist(
  userId: string,
  issueId: string,
): Promise<readonly IssueChecklistItem[]> {
  const owned = await getIssue(userId, issueId);
  if (!owned) throw new Error("Issue not found.");
  return db
    .select()
    .from(issueChecklistItem)
    .where(eq(issueChecklistItem.issueId, issueId))
    .orderBy(asc(issueChecklistItem.sortIndex), asc(issueChecklistItem.createdAt));
}

export async function setIssueChecklistChecked(
  userId: string,
  issueId: string,
  itemId: string,
  checked: boolean,
): Promise<IssueChecklistItem> {
  const owned = await getIssue(userId, issueId);
  if (!owned) throw new Error("Issue not found.");
  const [row] = await db
    .update(issueChecklistItem)
    .set({ checkedAt: checked ? new Date() : null })
    .where(
      and(
        eq(issueChecklistItem.id, itemId),
        eq(issueChecklistItem.issueId, issueId),
      ),
    )
    .returning();
  if (!row) throw new Error("Checklist item not found.");
  return row;
}

export async function applyTemplateToIssue(
  userId: string,
  templateId: string,
  issueId: string,
): Promise<readonly IssueChecklistItem[]> {
  const template = await getTaskList(userId, templateId);
  if (!template || template.kind !== "template") {
    throw new Error("Template not found.");
  }
  const owned = await getIssue(userId, issueId);
  if (!owned) throw new Error("Issue not found.");
  const existing = await listIssueChecklist(userId, issueId);
  const fresh = itemsToCopy(sourceIdsOf(existing), template.items);
  if (fresh.length > 0) {
    const start =
      existing.length === 0
        ? 0
        : Math.max(...existing.map((item) => item.sortIndex)) + 1;
    await db.insert(issueChecklistItem).values(
      fresh.map((item, index) => ({
        issueId,
        title: item.title,
        notes: item.notes,
        sortIndex: start + index,
        sourceItemId: item.id,
      })),
    );
  }
  if (!owned.listId) {
    await db
      .update(issue)
      .set({ listId: template.id, updatedAt: new Date() })
      .where(and(eq(issue.userId, userId), eq(issue.id, issueId)));
  }
  return listIssueChecklist(userId, issueId);
}

export async function startTemplate(
  userId: string,
  templateId: string,
  input: { readonly areaId?: string | null; readonly title?: string | null } = {},
) {
  const template = await getTaskList(userId, templateId);
  if (!template || template.kind !== "template") {
    throw new Error("Template not found.");
  }
  const areaId = input.areaId
    ? ((await getArea(userId, input.areaId))?.id ?? null)
    : null;
  const created = await createIssue(userId, {
    title: input.title?.trim() || template.name,
    areaId: areaId ?? (await inboxAreaId(userId)),
    listId: template.id,
  });
  await copyChecklist(created.id, template.items);
  const loaded = await getIssue(userId, created.id);
  if (!loaded) throw new Error("Issue not found.");
  return loaded;
}

function serializeItems(list: TaskListWithItems) {
  return list.items.map((item) => ({
    id: item.id,
    title: item.title,
    notes: item.notes,
    sortIndex: item.sortIndex,
  }));
}

export async function loadResponsibilityWorkspace(userId: string, now = new Date()) {
  const today = todayInTimeZone(LISTS_TIME_ZONE, now);
  const [areas, lists] = await Promise.all([
    db
      .select()
      .from(area)
      .where(eq(area.userId, userId))
      .orderBy(asc(area.sortIndex), asc(area.createdAt)),
    listTaskLists(userId),
  ]);

  const tracked = areas.filter((row) => isTrackedArea(row));
  const routines = lists.filter((list) => list.kind === "routine");
  const templates = lists.filter((list) => list.kind === "template");
  const routineIds = routines.map((list) => list.id);

  const occurrences: (OccurrenceSnapshot & { listId: string | null })[] =
    routineIds.length === 0
      ? []
      : await db
          .select({
            id: issue.id,
            status: issue.status,
            resolvedAt: issue.resolvedAt,
            completionNote: issue.completionNote,
            listOccurrence: issue.listOccurrence,
            dueDate: issue.dueDate,
            listId: issue.listId,
          })
          .from(issue)
          .where(
            and(
              eq(issue.userId, userId),
              inArray(issue.listId, routineIds),
              isNull(issue.listItemId),
            ),
          )
          .orderBy(desc(issue.resolvedAt));

  const byList = new Map<string, OccurrenceSnapshot[]>();
  for (const row of occurrences) {
    if (!row.listId) continue;
    const bucket = byList.get(row.listId) ?? [];
    bucket.push(row);
    byList.set(row.listId, bucket);
  }

  return {
    areas: tracked.map((row) => ({
      id: row.id,
      name: row.name,
      sortIndex: row.sortIndex,
      routines: routines
        .filter((list) => list.areaId === row.id)
        .map((list) => {
          const summary = summarizeOccurrences(byList.get(list.id) ?? []);
          const schedule = scheduleOf(list);
          return {
            id: list.id,
            name: list.name,
            cadence: list.cadence,
            weekday: list.weekday,
            monthDay: list.monthDay,
            month: list.month,
            leadDays: list.leadDays,
            targetCount: list.targetCount,
            scheduleLabel: formatRoutineSchedule(schedule, list.leadDays),
            nextDue: nextOccurrenceOnOrAfter(schedule, today),
            ...summary,
            items: serializeItems(list),
          };
        }),
    })),
    templates: templates.map((list) => ({
      id: list.id,
      name: list.name,
      items: serializeItems(list),
    })),
  };
}

export async function readResponsibility(userId: string, id: string, now = new Date()) {
  const workspace = await loadResponsibilityWorkspace(userId, now);
  for (const tracked of workspace.areas) {
    const routine = tracked.routines.find((row) => row.id === id);
    if (routine) {
      return { kind: "routine" as const, areaId: tracked.id, areaName: tracked.name, ...routine };
    }
  }
  const template = workspace.templates.find((row) => row.id === id);
  if (template) {
    return { kind: "template" as const, areaId: null, areaName: null, ...template };
  }
  return null;
}

export function serializeChecklistItem(item: IssueChecklistItem) {
  return {
    id: item.id,
    title: item.title,
    notes: item.notes,
    sortIndex: item.sortIndex,
    checkedAt: item.checkedAt ? item.checkedAt.toISOString() : null,
    sourceItemId: item.sourceItemId,
  };
}

export type ResponsibilityWorkspace = Awaited<
  ReturnType<typeof loadResponsibilityWorkspace>
>;
