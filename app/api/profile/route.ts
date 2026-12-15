import { NextResponse } from "next/server";

import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getUserProfile, patchUserProfile, ProfileConflictError, upsertUserProfile } from "@/lib/db/profile";
import { toProfileDto } from "@/lib/profile/serialize";
import { profilePatch, ProfileValidationError } from "@/lib/profile/validation";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/**
 * Identity profile for the mobile app. GET returns the signed-in user's
 * structured profile (or null). POST upserts the same fields Settings edits
 * on the web.
 */

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer || viewer.isAnonymous || setupStatus.storageMode !== "database") {
    return null;
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  return viewer;
}

export async function GET(request: Request) {
  const viewer = await requireViewer(request);

  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const profile = toProfileDto(await getUserProfile(viewer.id));

  return NextResponse.json({
    viewer: { id: viewer.id, name: viewer.name, email: viewer.email },
    profile,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);

  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;

  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const input = profilePatch(body);
    const row = body.expected === undefined
      ? await upsertUserProfile(viewer.id, input)
      : await patchUserProfile(viewer.id, input, profilePatch(body.expected));
    return NextResponse.json({ profile: toProfileDto(row) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ProfileConflictError || error instanceof ProfileValidationError) {
      return NextResponse.json({ error: error.message }, { status: error instanceof ProfileConflictError ? 409 : 400 });
    }
    return NextResponse.json({ error: "Could not save profile." }, { status: 500 });
  }
}
