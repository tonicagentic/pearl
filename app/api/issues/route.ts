import { NextResponse } from "next/server";

import {
  createIssue,
  deleteIssue,
  ensureIssueArea,
  ensureUserForPrincipal,
  flattenAreaOptions,
  getIssue,
  issueHistoryOptions,
  listIssueHistory,
  listOpenIssues,
  listRecentlyResolvedIssues,
  listAreas,
  reopenIssue,
  resolveIssue,
  updateIssue,
} from "@/lib/db/issues";
import { getGoal } from "@/lib/db/project-goals";
import { getProject } from "@/lib/db/projects";
import { issueState, todayIso } from "@/lib/issues";
import { createKey, expectedVersion, mutationFailure } from "@/lib/offline-http";
import { getSetupStatus } from "@/lib/setup";
import { getServerViewer } from "@/lib/session";

/** Accept a project id the viewer owns, or null to clear. Absent → undefined. */
async function ownedProjectIdOrNull(
  userId: string,
  value: unknown,
): Promise<string | null | undefined> {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("projectId must be a string or null.");
  }

  const owned = await getProject(userId, value);
  if (!owned) {
    throw new Error("Unknown project id.");
  }

  return owned.id;
}

/** Accept a goal id the viewer owns, or null to clear. Absent → undefined. */
async function ownedGoalIdOrNull(
  userId: string,
  value: unknown,
): Promise<string | null | undefined> {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw new Error("goalId must be a string or null.");
  }

  const owned = await getGoal(userId, value);
  if (!owned) {
    throw new Error("Unknown goal id.");
  }

  return owned.id;
}

/**
 * Issues data for the mobile app: the same principal-scoped projection the
 * web inbox renders, as JSON. GET returns open issues (with derived state),
 * recently resolved ones, and the area options; POST mutates with
 * an `op` field. Authenticated through the same better-auth session the web
 * app uses — the mobile client sends its session cookie.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoDateOrNull(value: unknown): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === null || value === "") {
    return null;
  }

  return typeof value === "string" && ISO_DATE.test(value) ? value : undefined;
}

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Sign in with durable storage configured." }, { status: 401 });
  }

  // The local-dev/password principal has no user row yet; issue rows need
  // the foreign key satisfied.
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  const params = new URL(request.url).searchParams;
  const all = params.get("all") === "1";
  const options = all ? issueHistoryOptions(params) : undefined;
  if (options === null) {
    return NextResponse.json({ error: "Invalid issue cursor or limit (1–500)." }, { status: 400 });
  }
  const [page, tree] = await Promise.all([
    options
      ? listIssueHistory(viewer.id, options)
      : Promise.all([
          listOpenIssues(viewer.id),
          listRecentlyResolvedIssues(viewer.id, new Date(Date.now() - 7 * 86_400_000).toISOString()),
        ]).then(([open, resolved]) => ({ issues: [...open, ...resolved] })),
    listAreas(viewer.id),
  ]);

  return NextResponse.json({
    viewer: { id: viewer.id, name: viewer.name, email: viewer.email },
    ...("nextCursor" in page ? { nextCursor: page.nextCursor } : {}),
    issues: page.issues.map((row) => ({
      ...row,
      state: issueState(row),
      dueSoon: row.status === "open" && row.dueDate !== null && row.dueDate <= todayIso(),
    })),
    options: flattenAreaOptions(tree),
    tree,
  });
}

export async function POST(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Sign in with durable storage configured." }, { status: 401 });
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  let body: Record<string, unknown>;

  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const op = body.op;

  try {
    if (op === "create") {
      const key = createKey(request);
      const title = typeof body.title === "string" ? body.title.trim() : "";

      if (!title) {
        return NextResponse.json({ error: "An issue needs a title." }, { status: 400 });
      }

      const areaName =
        typeof body.areaName === "string" ? body.areaName.trim() : "";

      if (!areaName) {
        return NextResponse.json(
          { error: "An issue needs a area to attach to." },
          { status: 400 },
        );
      }

      // Dates are optional: an absent field is null, not an error.
      const dueDate = isoDateOrNull(body.dueDate ?? null);
      const reviewDate = isoDateOrNull(body.reviewDate ?? null);

      if (dueDate === undefined || reviewDate === undefined) {
        return NextResponse.json({ error: "Dates must be YYYY-MM-DD." }, { status: 400 });
      }

      const projectId = await ownedProjectIdOrNull(viewer.id, body.projectId);
      const goalId = await ownedGoalIdOrNull(viewer.id, body.goalId);

      // The create_issue tool matches areas by name and creates
      // unknown ones — keep the same behavior here so capture never dead-ends.
      const area = await ensureIssueArea(viewer.id, areaName);

      const issue = await createIssue(viewer.id, {
        title,
        description:
          typeof body.description === "string" ? body.description.trim() || null : null,
        areaId: area.id,
        projectId: projectId ?? null,
        goalId: goalId ?? null,
        dueDate,
        reviewDate,
      }, key);

      return NextResponse.json({ issue: { ...issue, state: issueState(issue) } });
    }

    if (op === "get") {
      const id = typeof body.id === "string" ? body.id : "";

      if (!id) {
        return NextResponse.json({ error: "Issue id is required." }, { status: 400 });
      }

      const issue = await getIssue(viewer.id, id);

      if (!issue) {
        return NextResponse.json({ error: "Issue not found." }, { status: 404 });
      }

      return NextResponse.json({
        issue: {
          ...issue,
          state: issueState(issue),
          dueSoon:
            issue.status === "open" &&
            issue.dueDate !== null &&
            issue.dueDate <= todayIso(),
        },
      });
    }

    if (op === "resolve" || op === "reopen") {
      const id = typeof body.id === "string" ? body.id : "";

      if (!id) {
        return NextResponse.json({ error: "Issue not found." }, { status: 404 });
      }

      if (op === "resolve") {
        const completionNote =
          typeof body.completionNote === "string" ? body.completionNote : undefined;
        await resolveIssue(viewer.id, id, expectedVersion(request), completionNote);
      } else {
        await reopenIssue(viewer.id, id, expectedVersion(request));
      }

      const issue = await getIssue(viewer.id, id);
      if (!issue) return NextResponse.json({ error: "Issue not found." }, { status: 404 });
      return NextResponse.json({ issue: { ...issue, state: issueState(issue) } });
    }

    if (op === "update") {
      const id = typeof body.id === "string" ? body.id : "";

      if (!id || !(await getIssue(viewer.id, id))) {
        return NextResponse.json({ error: "Issue not found." }, { status: 404 });
      }

      // Absent date fields mean "leave unchanged"; present ones must be valid
      // dates or explicit nulls (clearing).
      const dueDate = body.dueDate === undefined ? undefined : isoDateOrNull(body.dueDate);
      const reviewDate =
        body.reviewDate === undefined ? undefined : isoDateOrNull(body.reviewDate);

      if (dueDate === undefined && body.dueDate !== undefined) {
        return NextResponse.json({ error: "Dates must be YYYY-MM-DD." }, { status: 400 });
      }

      if (reviewDate === undefined && body.reviewDate !== undefined) {
        return NextResponse.json({ error: "Dates must be YYYY-MM-DD." }, { status: 400 });
      }

      const projectId = await ownedProjectIdOrNull(viewer.id, body.projectId);
      const goalId = await ownedGoalIdOrNull(viewer.id, body.goalId);

      const updated = await updateIssue(viewer.id, id, {
        ...(typeof body.title === "string" && body.title.trim()
          ? { title: body.title.trim() }
          : {}),
        ...(body.description !== undefined
          ? {
              description:
                typeof body.description === "string" ? body.description.trim() || null : null,
            }
          : {}),
        ...(projectId !== undefined ? { projectId } : {}),
        ...(goalId !== undefined ? { goalId } : {}),
        ...(dueDate !== undefined ? { dueDate } : {}),
        ...(reviewDate !== undefined ? { reviewDate } : {}),
      }, expectedVersion(request));
      if (!updated) return NextResponse.json({ error: "Issue not found." }, { status: 404 });

      const issue = await getIssue(viewer.id, id);

      return NextResponse.json({ issue: issue ? { ...issue, state: issueState(issue) } : null });
    }

    if (op === "delete") {
      const id = typeof body.id === "string" ? body.id : "";

      if (!id || !(await deleteIssue(viewer.id, id, expectedVersion(request)))) {
        return NextResponse.json({ error: "Issue not found." }, { status: 404 });
      }

      return NextResponse.json({ deleted: true, id });
    }

    return NextResponse.json({ error: `Unknown op: ${String(op)}` }, { status: 400 });
  } catch (error) {
    return mutationFailure(error, "Failed.");
  }
}
