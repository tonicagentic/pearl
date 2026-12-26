import { eq, sql } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { userDiagnosticsSettings } from "@/lib/db/schema";

export type DiagnosticsSettings = {
  readonly shareDiagnostics: boolean;
  readonly shareAiTraces: boolean;
  readonly includeConversationContent: boolean;
  readonly privateDailyReview: boolean;
  readonly excludedChatIds: readonly string[];
};

export type DiagnosticsSettingsPatch = Partial<
  Pick<
    DiagnosticsSettings,
    "shareDiagnostics" | "shareAiTraces" | "includeConversationContent" | "privateDailyReview"
  >
>;

export const DEFAULT_DIAGNOSTICS_SETTINGS: DiagnosticsSettings = {
  shareDiagnostics: false,
  shareAiTraces: false,
  includeConversationContent: false,
  privateDailyReview: false,
  excludedChatIds: [],
};

export async function getDiagnosticsSettings(
  userId: string,
): Promise<DiagnosticsSettings> {
  const [row] = await db
    .select(selection)
    .from(userDiagnosticsSettings)
    .where(eq(userDiagnosticsSettings.userId, userId))
    .limit(1);
  return row ?? DEFAULT_DIAGNOSTICS_SETTINGS;
}

const selection = {
  shareDiagnostics: userDiagnosticsSettings.shareDiagnostics,
  shareAiTraces: userDiagnosticsSettings.shareAiTraces,
  includeConversationContent: userDiagnosticsSettings.includeConversationContent,
  privateDailyReview: userDiagnosticsSettings.privateDailyReview,
  excludedChatIds: userDiagnosticsSettings.excludedChatIds,
};

/** Unavailable storage is never consent. Used by the agent, not the settings UI. */
export async function hasAiTraceConsent(userId: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ enabled: userDiagnosticsSettings.shareAiTraces })
      .from(userDiagnosticsSettings)
      .where(eq(userDiagnosticsSettings.userId, userId))
      .limit(1);
    return row?.enabled === true;
  } catch {
    return false;
  }
}

/** A server-bound chat can identify an early AI span that has no model context yet. */
export async function getAiTraceSessionOwner(sessionId: string): Promise<string | undefined> {
  const { rows } = await db.execute<{ userId: string }>(sql`
    select distinct user_id as "userId" from chat
    where eve_session->>'sessionId' = ${sessionId}
      and eve_session->'_pearlServerBound' = 'true'::jsonb
    limit 2
  `);
  return rows.length === 1 ? rows[0].userId : undefined;
}

export async function updateDiagnosticsSettings(
  userId: string,
  patch: DiagnosticsSettingsPatch,
): Promise<DiagnosticsSettings> {
  const now = new Date();
  const [next] = await db
    .insert(userDiagnosticsSettings)
    .values({
      userId,
      shareDiagnostics: patch.shareDiagnostics ?? false,
      shareAiTraces: patch.shareAiTraces ?? false,
      includeConversationContent: patch.shareDiagnostics === true &&
        patch.includeConversationContent === true,
      privateDailyReview: patch.privateDailyReview ?? false,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userDiagnosticsSettings.userId,
      set: {
        shareDiagnostics: patch.shareDiagnostics,
        shareAiTraces: patch.shareAiTraces,
        includeConversationContent:
          patch.shareDiagnostics === undefined && patch.includeConversationContent === undefined
            ? undefined
            : sql<boolean>`case
                when ${patch.shareDiagnostics ?? userDiagnosticsSettings.shareDiagnostics}
                then ${patch.includeConversationContent ?? userDiagnosticsSettings.includeConversationContent}
                else false end`,
        privateDailyReview: patch.privateDailyReview,
        updatedAt: now,
      },
    })
    .returning(selection);
  return next;
}

export async function setDiagnosticsChatExcluded(
  userId: string,
  chatId: string,
  excluded: boolean,
): Promise<DiagnosticsSettings> {
  const now = new Date();
  const ids = userDiagnosticsSettings.excludedChatIds;
  const [next] = await db
    .insert(userDiagnosticsSettings)
    .values({
      userId,
      excludedChatIds: excluded ? [chatId] : [],
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userDiagnosticsSettings.userId,
      set: {
        excludedChatIds: excluded
          ? sql`case when ${chatId} = any(${ids}) then ${ids} else array_append(${ids}, ${chatId}) end`
          : sql`array_remove(${ids}, ${chatId})`,
        updatedAt: now,
      },
    })
    .returning(selection);
  return next;
}
