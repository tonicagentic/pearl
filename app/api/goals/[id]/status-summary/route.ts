import { NextResponse } from "next/server";

import { getGoalStatusSummary } from "@/lib/goals/status-summary";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer(request?: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request?.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return null;
  }
  return viewer;
}

/** LLM overview of recent activity + latest stored progress status. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: goalId } = await context.params;

  try {
    const summary = await getGoalStatusSummary(viewer.id, goalId);
    if (!summary) {
      return NextResponse.json({ error: "Goal not found." }, { status: 404 });
    }
    return NextResponse.json(summary);
  } catch {
    // Soft-fail so the card can still show stored status from the workspace.
    return NextResponse.json({
      progressStatus: null,
      overview: "",
    });
  }
}
