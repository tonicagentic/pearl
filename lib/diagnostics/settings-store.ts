import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { userDiagnosticsSettings } from "@/lib/db/schema";

export type DiagnosticsSettings = {
  readonly shareDiagnostics: boolean;
  readonly includeConversationContent: boolean;
  readonly privateDailyReview: boolean;
  readonly excludedChatIds: readonly string[];
};

export type DiagnosticsSettingsPatch = Partial<
  Pick<
    DiagnosticsSettings,
    "shareDiagnostics" | "includeConversationContent" | "privateDailyReview"
  >
>;

export const DEFAULT_DIAGNOSTICS_SETTINGS: DiagnosticsSettings = {
  shareDiagnostics: false,
  includeConversationContent: false,
  privateDailyReview: false,
  excludedChatIds: [],
};

export async function getDiagnosticsSettings(
  userId: string,
): Promise<DiagnosticsSettings> {
  const [row] = await db
    .select({
      shareDiagnostics: userDiagnosticsSettings.shareDiagnostics,
      includeConversationContent:
        userDiagnosticsSettings.includeConversationContent,
      privateDailyReview: userDiagnosticsSettings.privateDailyReview,
      excludedChatIds: userDiagnosticsSettings.excludedChatIds,
    })
    .from(userDiagnosticsSettings)
    .where(eq(userDiagnosticsSettings.userId, userId))
    .limit(1);
  if (!row) return DEFAULT_DIAGNOSTICS_SETTINGS;
  return {
    shareDiagnostics: row.shareDiagnostics,
    includeConversationContent: row.includeConversationContent,
    privateDailyReview: row.privateDailyReview,
    excludedChatIds: row.excludedChatIds ?? [],
  };
}

export async function updateDiagnosticsSettings(
  userId: string,
  patch: DiagnosticsSettingsPatch,
): Promise<DiagnosticsSettings> {
  const current = await getDiagnosticsSettings(userId);
  const merged = { ...current, ...definedPatch(patch) };
  const next: DiagnosticsSettings = {
    ...merged,
    includeConversationContent:
      merged.shareDiagnostics ? merged.includeConversationContent : false,
  };
  const now = new Date();
  await db
    .insert(userDiagnosticsSettings)
    .values({
      userId,
      shareDiagnostics: next.shareDiagnostics,
      includeConversationContent: next.includeConversationContent,
      privateDailyReview: next.privateDailyReview,
      excludedChatIds: [...next.excludedChatIds],
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userDiagnosticsSettings.userId,
      set: {
        shareDiagnostics: next.shareDiagnostics,
        includeConversationContent: next.includeConversationContent,
        privateDailyReview: next.privateDailyReview,
        excludedChatIds: [...next.excludedChatIds],
        updatedAt: now,
      },
    });
  return next;
}

export async function setDiagnosticsChatExcluded(
  userId: string,
  chatId: string,
  excluded: boolean,
): Promise<DiagnosticsSettings> {
  const current = await getDiagnosticsSettings(userId);
  const nextExcluded = new Set(current.excludedChatIds);
  if (excluded) nextExcluded.add(chatId);
  else nextExcluded.delete(chatId);
  const merged = {
    ...current,
    excludedChatIds: [...nextExcluded],
  };
  const now = new Date();
  await db
    .insert(userDiagnosticsSettings)
    .values({
      userId,
      shareDiagnostics: merged.shareDiagnostics,
      includeConversationContent: merged.includeConversationContent,
      privateDailyReview: merged.privateDailyReview,
      excludedChatIds: [...merged.excludedChatIds],
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userDiagnosticsSettings.userId,
      set: {
        shareDiagnostics: merged.shareDiagnostics,
        includeConversationContent: merged.includeConversationContent,
        privateDailyReview: merged.privateDailyReview,
        excludedChatIds: [...merged.excludedChatIds],
        updatedAt: now,
      },
    });
  return merged;
}

function definedPatch(
  patch: DiagnosticsSettingsPatch,
): DiagnosticsSettingsPatch {
  return {
    ...(patch.shareDiagnostics !== undefined
      ? { shareDiagnostics: patch.shareDiagnostics }
      : {}),
    ...(patch.includeConversationContent !== undefined
      ? { includeConversationContent: patch.includeConversationContent }
      : {}),
    ...(patch.privateDailyReview !== undefined
      ? { privateDailyReview: patch.privateDailyReview }
      : {}),
  };
}
