import { NextResponse } from "next/server";

import {
  createLibraryQuote,
  listLibraryQuotes,
  listLibraryQuotesForChat,
} from "@/lib/db/library-quotes";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return null;
  }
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

  const chatId = new URL(request.url).searchParams.get("chatId")?.trim();
  const quotes = chatId
    ? await listLibraryQuotesForChat(viewer.id, chatId)
    : await listLibraryQuotes(viewer.id);
  return NextResponse.json({ quotes });
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    readonly id?: string;
    readonly text?: string;
    readonly chatId?: string | null;
    readonly messageId?: string | null;
  };

  if (!body || (body.id !== undefined && (
    typeof body.id !== "string" ||
    !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(body.id)
  ))) {
    return NextResponse.json({ error: "Invalid quote id." }, { status: 400 });
  }
  try {
    const quote = await createLibraryQuote(viewer.id, {
      id: body.id,
      text: typeof body.text === "string" ? body.text : "",
      chatId: body.chatId,
      messageId: body.messageId,
    });
    return NextResponse.json({ quote });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to save quote.",
      },
      { status: 400 },
    );
  }
}
