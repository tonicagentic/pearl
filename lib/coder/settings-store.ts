import { eq } from "drizzle-orm";

import {
  coerceCoderSettings,
  DEFAULT_CODER_SETTINGS,
  normalizeCoderSettings,
  type CoderSettings,
  type CoderSettingsPatch,
} from "@/lib/coder/settings";
import { db } from "@/lib/db/client";
import { userCoderSettings } from "@/lib/db/schema";

/** Read this account's Coder behavior settings, or built-in defaults. */
export async function getCoderSettings(userId: string): Promise<CoderSettings> {
  try {
    const [row] = await db
      .select({
        modelMode: userCoderSettings.modelMode,
        prMode: userCoderSettings.prMode,
        pushApproval: userCoderSettings.pushApproval,
        defaultRepo: userCoderSettings.defaultRepo,
      })
      .from(userCoderSettings)
      .where(eq(userCoderSettings.userId, userId))
      .limit(1);
    if (!row) return DEFAULT_CODER_SETTINGS;
    return coerceCoderSettings(row);
  } catch {
    return DEFAULT_CODER_SETTINGS;
  }
}

export async function updateCoderSettings(
  userId: string,
  patch: CoderSettingsPatch,
): Promise<CoderSettings> {
  const current = await getCoderSettings(userId);
  const next = normalizeCoderSettings({
    ...current,
    ...definedPatch(patch),
  });
  const now = new Date();
  await db
    .insert(userCoderSettings)
    .values({
      userId,
      modelMode: next.modelMode,
      prMode: next.prMode,
      pushApproval: next.pushApproval,
      defaultRepo: next.defaultRepo,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userCoderSettings.userId,
      set: {
        modelMode: next.modelMode,
        prMode: next.prMode,
        pushApproval: next.pushApproval,
        defaultRepo: next.defaultRepo,
        updatedAt: now,
      },
    });
  return next;
}

function definedPatch(patch: CoderSettingsPatch): Partial<CoderSettings> {
  return {
    ...(patch.modelMode !== undefined ? { modelMode: patch.modelMode } : {}),
    ...(patch.prMode !== undefined ? { prMode: patch.prMode } : {}),
    ...(patch.pushApproval !== undefined
      ? { pushApproval: patch.pushApproval }
      : {}),
    ...(patch.defaultRepo !== undefined
      ? { defaultRepo: patch.defaultRepo }
      : {}),
  };
}
