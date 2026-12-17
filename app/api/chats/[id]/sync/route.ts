import { NextResponse } from "next/server";
import { ChatWriteConflict, chatWriteInput } from "@/lib/db/chat-write";
import {
  appendChatEventsAction,
  clearChatPendingMessageAction,
  markChatPendingMessageAction,
  markChatReadAction,
  saveChatSessionStateAction,
  saveChatSnapshotAction,
  upgradeChatTitleAction,
} from "@/app/actions/chat";

/**
 * Mobile chat persistence: the eve store's session cursor and event stream
 * are saved through the same server actions the web uses, so a chat opened on
 * either surface resumes from the same durable state. The event batch and
 * cursor commit together, or the client must reload the winning writer.
 */
export async function POST(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const body = (await request.json().catch(() => null)) as {
    readonly events?: readonly unknown[];
    readonly append?: readonly { readonly event: unknown; readonly eventIndex: number }[];
    readonly pendingUserMessage?: string;
    readonly deniedPendingMessage?: string;
    readonly session?: unknown;
    readonly expectedSessionId?: unknown;
    readonly expectedNextIndex?: unknown;
    readonly markRead?: boolean;
    readonly upgradeTitleFrom?: string;
  };

  if (!body || typeof body !== "object" || (body.events !== undefined && body.append !== undefined)) {
    return NextResponse.json({ error: "Invalid sync request." }, { status: 400 });
  }
  const parsed = chatWriteInput.safeParse({ ...body, session: body.session ?? undefined });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sync cursor." }, { status: 400 });
  }
  const { id: chatId } = await params;
  const write = { chatId, ...parsed.data };
  const conflict = () => NextResponse.json({ ok: false, conflict: true }, { status: 409 });

  try {
    if (body.markRead === true) {
      const result = await markChatReadAction(chatId);
      return NextResponse.json(result);
    }

    if (body.append !== undefined) {
      if (!Array.isArray(body.append) || body.append.some(
        (entry) => !Number.isSafeInteger(entry?.eventIndex) || entry.eventIndex < 0 ||
          typeof entry.event !== "object" || entry.event === null,
      )) {
        return NextResponse.json({ error: "Invalid event batch." }, { status: 400 });
      }
      const result = await appendChatEventsAction({
        ...write,
        events: body.append as Parameters<typeof appendChatEventsAction>[0]["events"],
      });
      if (!result.ok) return conflict();
    } else if (body.deniedPendingMessage !== undefined) {
      if (typeof body.deniedPendingMessage !== "string" || !body.deniedPendingMessage.trim()) {
        return NextResponse.json({ error: "Invalid pending message." }, { status: 400 });
      }
      return NextResponse.json(await clearChatPendingMessageAction(chatId, body.deniedPendingMessage));
    } else if (body.pendingUserMessage !== undefined) {
      if (typeof body.pendingUserMessage !== "string") {
        return NextResponse.json({ error: "Invalid pending message." }, { status: 400 });
      }
      await markChatPendingMessageAction({ chatId, message: body.pendingUserMessage });
      return NextResponse.json({ ok: true });
    } else if (body.events !== undefined) {
      if (!Array.isArray(body.events)) {
        return NextResponse.json({ error: "events must be an array." }, { status: 400 });
      }

      const result = await saveChatSnapshotAction({
        ...write,
        events: body.events as Parameters<typeof saveChatSnapshotAction>[0]["events"],
        session: write.session,
      });

      return NextResponse.json(result);
    } else if (write.session) {
      const result = await saveChatSessionStateAction({ ...write, session: write.session });
      if (!result.ok) return conflict();
    }

    if (
      typeof body.upgradeTitleFrom === "string" &&
      body.upgradeTitleFrom.trim()
    ) {
      const titled = await upgradeChatTitleAction({
        chatId,
        firstUserText: body.upgradeTitleFrom,
      });
      return NextResponse.json(titled);
    }

    if (body.append !== undefined || write.session) return NextResponse.json({ ok: true });
    return NextResponse.json({ error: "Nothing to sync." }, { status: 400 });
  } catch (error) {
    if (error instanceof ChatWriteConflict) return conflict();
    if (error instanceof Error && error.message === "Sign in to continue.") {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    throw error;
  }
}
