"use server";

import {
  BuiltinSpecialistPrefsError,
  getBuiltinSpecialistPrefs,
  updateBuiltinSpecialistPrefs,
  type BuiltinSpecialistPrefs,
} from "@/lib/builtin-specialists/prefs";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);
  if (!viewer || setup.storageMode !== "database") {
    throw new Error("Sign in with durable storage configured.");
  }
  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  return viewer;
}

export async function getBuiltinSpecialistPrefsAction(
  slug: string,
): Promise<BuiltinSpecialistPrefs> {
  const viewer = await requireViewer();
  return getBuiltinSpecialistPrefs(viewer.id, slug);
}

export async function updateBuiltinSpecialistPrefsAction(input: {
  readonly slug: string;
  readonly instructions?: string;
  readonly connectionIds?: readonly string[];
}): Promise<BuiltinSpecialistPrefs> {
  const viewer = await requireViewer();
  try {
    return await updateBuiltinSpecialistPrefs(viewer.id, input.slug, {
      instructions: input.instructions,
      connectionIds: input.connectionIds,
    });
  } catch (error) {
    if (error instanceof BuiltinSpecialistPrefsError) throw error;
    throw error;
  }
}
