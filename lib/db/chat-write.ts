import { sql } from "drizzle-orm";
import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { z } from "zod";
import { db } from "@/lib/db/client";

export type ChatWriteGuard = {
  readonly expectedSessionId?: string | null;
  readonly expectedNextIndex?: number;
};

export type ChatWrite = ChatWriteGuard & {
  readonly chatId: string;
  readonly userId: string;
  readonly session?: ClientSessionState;
};

const index = z.number().int().nonnegative().max(2_147_483_647);
const sessionId = z.string().min(1).max(256).refine(id => id.trim() === id);
export const chatWriteGuard = z.object({
  expectedSessionId: sessionId.nullable().optional(),
  expectedNextIndex: index.optional(),
});
export const chatSessionInput = z.object({
  sessionId,
  streamIndex: z.number().int().nonnegative(),
  inbox: z.string().optional(),
});
export const chatWriteInput = chatWriteGuard.extend({
  session: chatSessionInput.optional(),
});
const eventShape = z.object({
  type: z.string().min(1),
  meta: z.object({
    position: z.object({ line: z.number().int().nonnegative(), index }).optional(),
    next: z.number().int().nonnegative().optional(),
    endOfLine: z.boolean().optional(),
  }).optional(),
});

export class ChatWriteConflict extends Error {
  constructor() {
    super("Chat changed or unavailable. Reopen it before saving.");
  }
}

export function isSessionInUse(error: unknown) {
  const pg = (error as { cause?: { code?: string; constraint?: string } })?.cause;
  return pg?.code === "23505" && pg.constraint === "chat_session_in_use";
}

type Receipt = { id: string; title: string; updatedAt: string; eventIndex: number };

export async function writeChat(
  input: ChatWrite,
  kind: "append" | "snapshot" | "authorization",
  events: readonly SessionStreamEvent[],
  start?: number,
): Promise<Receipt> {
  // Only send whitelisted cursor fields. In particular, _archiveStart is
  // assigned by the database, never restored from a client-side snapshot.
  const parsed = chatWriteInput.safeParse(input);
  if (!parsed.success || !Array.isArray(events) || !input.chatId || typeof input.chatId !== "string"
    || (start !== undefined && !index.safeParse(start).success)
    || (start ?? parsed.data.expectedNextIndex ?? 0) + events.length > 2_147_483_647
    || events.some(event => !eventShape.safeParse(event).success)) {
    throw new ChatWriteConflict();
  }
  const request = JSON.stringify({ ...parsed.data, kind, events, start });
  try {
    const { rows } = await db.execute<{ receipt: Receipt | null }>(sql`
      select pearl_write_chat(${input.chatId}, ${input.userId}, ${request}::jsonb) as receipt
    `);
    if (!rows[0]?.receipt) throw new ChatWriteConflict();
    return rows[0].receipt;
  } catch (error) {
    if (isSessionInUse(error)) throw new ChatWriteConflict();
    throw error;
  }
}
