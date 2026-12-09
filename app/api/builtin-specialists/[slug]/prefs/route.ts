import { NextResponse } from "next/server";

import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import {
  BuiltinSpecialistPrefsError,
  getBuiltinSpecialistPrefs,
  updateBuiltinSpecialistPrefs,
} from "@/lib/builtin-specialists/prefs";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return null;
  }
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  return viewer;
}

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly slug: string }> },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const { slug } = await context.params;
  if (!isBuiltinSpecialistSlug(slug)) {
    return NextResponse.json({ error: "Unknown specialist." }, { status: 404 });
  }
  const prefs = await getBuiltinSpecialistPrefs(viewer.id, slug);
  return NextResponse.json({ prefs });
}

export async function PATCH(
  request: Request,
  context: { readonly params: Promise<{ readonly slug: string }> },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const { slug } = await context.params;
  if (!isBuiltinSpecialistSlug(slug)) {
    return NextResponse.json({ error: "Unknown specialist." }, { status: 404 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    readonly instructions?: string;
    readonly connectionIds?: readonly string[];
  };
  try {
    const prefs = await updateBuiltinSpecialistPrefs(viewer.id, slug, {
      instructions: body.instructions,
      connectionIds: body.connectionIds,
    });
    return NextResponse.json({ prefs });
  } catch (error) {
    const message =
      error instanceof BuiltinSpecialistPrefsError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Failed to update prefs.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
