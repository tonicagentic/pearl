import { NextResponse } from "next/server";

import { ensureUserForPrincipal } from "@/lib/db/issues";
import {
  applyTemplateToIssue,
  createTrackedArea,
  deleteRoutine,
  deleteTemplate,
  listIssueChecklist,
  loadResponsibilityWorkspace,
  markRoutineDone,
  renameTrackedArea,
  saveRoutine,
  saveTemplate,
  serializeChecklistItem,
  setIssueChecklistChecked,
  startTemplate,
  untrackArea,
} from "@/lib/db/responsibilities";
import type { TaskListCadence } from "@/lib/db/schema";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const CADENCES = new Set<TaskListCadence>([
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
]);

async function requireViewer(request?: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request?.headers);
  if (!viewer || setupStatus.storageMode !== "database") return null;
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  return viewer;
}

function cadenceOf(value: unknown): TaskListCadence | null {
  return typeof value === "string" && CADENCES.has(value as TaskListCadence)
    ? (value as TaskListCadence)
    : null;
}

function intOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function itemsOf(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { id?: unknown; title?: unknown; notes?: unknown };
    if (typeof row.title !== "string") return [];
    return [
      {
        id: typeof row.id === "string" ? row.id : undefined,
        title: row.title,
        notes: typeof row.notes === "string" ? row.notes : null,
      },
    ];
  });
}

function failure(error: unknown) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Could not update responsibilities." },
    { status: 400 },
  );
}

/** Responsibilities workspace: tracked areas, routines, and templates. */
export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const issueId = new URL(request.url).searchParams.get("checklist");
  if (issueId) {
    try {
      const items = await listIssueChecklist(viewer.id, issueId);
      return NextResponse.json({ items: items.map(serializeChecklistItem) });
    } catch (error) {
      return failure(error);
    }
  }
  const workspace = await loadResponsibilityWorkspace(viewer.id);
  return NextResponse.json(workspace);
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    switch (body.op) {
      case "create-area": {
        const area = await createTrackedArea(
          viewer.id,
          typeof body.name === "string" ? body.name : "",
        );
        return NextResponse.json({ area: { id: area.id, name: area.name } });
      }
      case "rename-area": {
        const area = await renameTrackedArea(
          viewer.id,
          typeof body.id === "string" ? body.id : "",
          typeof body.name === "string" ? body.name : "",
        );
        return NextResponse.json({ area: { id: area.id, name: area.name } });
      }
      case "untrack-area": {
        await untrackArea(viewer.id, typeof body.id === "string" ? body.id : "");
        return NextResponse.json({ ok: true });
      }
      case "save-routine": {
        const cadence = cadenceOf(body.cadence);
        if (!cadence) {
          return NextResponse.json({ error: "Choose how often this happens." }, { status: 400 });
        }
        const list = await saveRoutine(viewer.id, {
          id: typeof body.id === "string" ? body.id : undefined,
          areaId: typeof body.areaId === "string" ? body.areaId : "",
          name: typeof body.name === "string" ? body.name : "",
          cadence,
          weekday: intOrNull(body.weekday),
          monthDay: intOrNull(body.monthDay),
          month: intOrNull(body.month),
          leadDays: intOrNull(body.leadDays),
          targetCount: intOrNull(body.targetCount),
          items: itemsOf(body.items),
        });
        return NextResponse.json({ id: list.id });
      }
      case "delete-routine": {
        await deleteRoutine(viewer.id, typeof body.id === "string" ? body.id : "");
        return NextResponse.json({ ok: true });
      }
      case "mark-done": {
        const result = await markRoutineDone(
          viewer.id,
          typeof body.id === "string" ? body.id : "",
          typeof body.note === "string" ? body.note : null,
        );
        return NextResponse.json(result);
      }
      case "save-template": {
        const list = await saveTemplate(viewer.id, {
          id: typeof body.id === "string" ? body.id : undefined,
          name: typeof body.name === "string" ? body.name : "",
          items: itemsOf(body.items),
        });
        return NextResponse.json({ id: list.id });
      }
      case "delete-template": {
        await deleteTemplate(viewer.id, typeof body.id === "string" ? body.id : "");
        return NextResponse.json({ ok: true });
      }
      case "start-template": {
        const issue = await startTemplate(
          viewer.id,
          typeof body.id === "string" ? body.id : "",
          {
            areaId: typeof body.areaId === "string" ? body.areaId : null,
            title: typeof body.title === "string" ? body.title : null,
          },
        );
        return NextResponse.json({ issueId: issue.id });
      }
      case "apply-template": {
        const items = await applyTemplateToIssue(
          viewer.id,
          typeof body.id === "string" ? body.id : "",
          typeof body.issueId === "string" ? body.issueId : "",
        );
        return NextResponse.json({ items: items.map(serializeChecklistItem) });
      }
      case "check-item": {
        const item = await setIssueChecklistChecked(
          viewer.id,
          typeof body.issueId === "string" ? body.issueId : "",
          typeof body.itemId === "string" ? body.itemId : "",
          body.checked === true,
        );
        return NextResponse.json({ item: serializeChecklistItem(item) });
      }
      default:
        return NextResponse.json({ error: "Unknown operation." }, { status: 400 });
    }
  } catch (error) {
    return failure(error);
  }
}
