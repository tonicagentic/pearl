import { and, eq } from "drizzle-orm";

import {
  BUILTIN_SPECIALIST_MARKER,
  CHAT_ID_MARKER,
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
 * Resolve the active built-in specialist for this turn from client markers
 * or the chat row. Never trust an unknown slug.
 */
export async function resolveActiveBuiltinSpecialist(input: {
  readonly userId: string;
  readonly messages: readonly ScannedMessage[];
}): Promise<BuiltinSpecialistDef | null> {
  const fromMarker = readMarker(input.messages, BUILTIN_SPECIALIST_MARKER);
  const chatId = readMarker(input.messages, CHAT_ID_MARKER);

  let key = fromMarker;
  if (!isBuiltinSpecialistSlug(key) && chatId) {
    const [row] = await db
      .select({ builtinSpecialistKey: chat.builtinSpecialistKey })
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, input.userId)))
      .limit(1);
    key = row?.builtinSpecialistKey ?? null;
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
