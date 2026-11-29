import { NextResponse } from "next/server";

import { deleteUpdate } from "@/lib/db/project-updates";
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

/** Delete an activity update owned by the viewer. */
export async function DELETE(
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

  const { id } = await context.params;
  const deleted = await deleteUpdate(viewer.id, id);
  if (!deleted) {
    return NextResponse.json({ error: "Update not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
