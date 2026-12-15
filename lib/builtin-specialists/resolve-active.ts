import { and, eq } from "drizzle-orm";

import {
  CHAT_ID_MARKER,
  WORK_MODE_MARKER,
} from "@/lib/agent-mode-context";
import {
  builtinSpecialistBySlug,
  isBuiltinSpecialistSlug,
  type BuiltinSpecialistDef,
} from "@/lib/builtin-specialists/catalog";
import {
  readMarker,
  type ScannedMessage,
} from "@/lib/custom-agents/resolve-active";
import { db } from "@/lib/db/client";
import { chat } from "@/lib/db/schema";

/**
 * Fallback for definitions without a resolved turn profile. History origin
 * is not a work preference; in particular, a stored Auto clears the pin.
 */
export async function resolveActiveBuiltinSpecialist(input: {
  readonly userId: string;
  readonly messages: readonly ScannedMessage[];
}): Promise<BuiltinSpecialistDef | null> {
  const chatId = readMarker(input.messages, CHAT_ID_MARKER);

  let key = readMarker(input.messages, WORK_MODE_MARKER);
  if (chatId) {
    const [row] = await db
      .select({ mode: chat.workMode })
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, input.userId)))
      .limit(1);
    key = row?.mode ?? null;
  }

  if (!isBuiltinSpecialistSlug(key)) return null;
  return builtinSpecialistBySlug(key);
}

export async function getBuiltinSpecialistKeyForChat(
  userId: string,
  chatId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ builtinSpecialistKey: chat.builtinSpecialistKey })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
    .limit(1);
  const key = row?.builtinSpecialistKey ?? null;
  return isBuiltinSpecialistSlug(key) ? key : null;
}
