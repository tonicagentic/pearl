import { NextResponse } from "next/server";

import { ensureUserForPrincipal } from "@/lib/db/issues";
import {
  getUserOnboarding,
  saveUserOnboarding,
} from "@/lib/db/onboarding";
import {
  OnboardingValidationError,
  parseOnboardingPatch,
} from "@/lib/onboarding/catalog";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" };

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

  return NextResponse.json(
    { onboarding: await getUserOnboarding(viewer.id) },
    { headers: PRIVATE_NO_STORE },
  );
}

export async function PATCH(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const onboarding = await saveUserOnboarding(
      viewer.id,
      parseOnboardingPatch(body),
    );
    return NextResponse.json(
      { onboarding },
      { headers: PRIVATE_NO_STORE },
    );
  } catch (error) {
    if (error instanceof OnboardingValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Could not save onboarding." },
      { status: 500 },
    );
  }
}
