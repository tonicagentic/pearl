import { authedJson } from "./http";

export type ChecklistItemDto = {
  readonly id: string;
  readonly title: string;
  readonly notes: string | null;
  readonly sortIndex: number;
  readonly checkedAt?: string | null;
  readonly sourceItemId?: string | null;
};

export type RoutineDto = {
  readonly id: string;
  readonly name: string;
  readonly cadence: string | null;
  readonly weekday: number | null;
  readonly monthDay: number | null;
  readonly month: number | null;
  readonly leadDays: number;
  readonly targetCount: number | null;
  readonly scheduleLabel: string;
  readonly nextDue: string | null;
  readonly openIssueId: string | null;
  readonly openIssueDue: string | null;
  readonly lastDoneAt: string | null;
  readonly lastDoneNote: string | null;
  readonly items: readonly ChecklistItemDto[];
};

export type RoutineAreaDto = {
  readonly id: string;
  readonly name: string;
  readonly routines: readonly RoutineDto[];
};

export type TemplateDto = {
  readonly id: string;
  readonly name: string;
  readonly items: readonly ChecklistItemDto[];
};

export type RoutinesDto = {
  readonly areas: readonly RoutineAreaDto[];
  readonly templates: readonly TemplateDto[];
};

export function fetchRoutines(signal?: AbortSignal) {
  return authedJson<RoutinesDto>("/api/routines", { signal });
}

export function fetchChecklist(issueId: string) {
  return authedJson<{ items: ChecklistItemDto[] }>(
    `/api/routines?checklist=${encodeURIComponent(issueId)}`,
  ).then((payload) => payload.items);
}

export function postRoutines(body: Record<string, unknown>) {
  return authedJson<Record<string, unknown>>("/api/routines", {
    method: "POST",
    json: body,
  });
}

export function applyTemplate(templateId: string, issueId: string) {
  return postRoutines({ op: "apply-template", id: templateId, issueId }).then(
    (payload) => payload.items as ChecklistItemDto[],
  );
}

export function setChecklistItem(issueId: string, itemId: string, checked: boolean) {
  return postRoutines({ op: "check-item", issueId, itemId, checked });
}
