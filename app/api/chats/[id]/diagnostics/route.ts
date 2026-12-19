import { NextResponse } from "next/server";

import { getChatForUser } from "@/lib/db/queries";
import {
  getDiagnosticsSettings,
  setDiagnosticsChatExcluded,
} from "@/lib/diagnostics/settings-store";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

type Context = { params: Promise<{ id: string }> };

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") return null;
  return viewer;
}

export async function GET(request: Request, context: Context) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const chat = await getChatForUser(id, viewer.id);
  if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  const settings = await getDiagnosticsSettings(viewer.id);
  return NextResponse.json({
    chatId: id,
    excluded: settings.excludedChatIds.includes(id),
  });
}

export async function POST(request: Request, context: Context) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const chat = await getChatForUser(id, viewer.id);
  if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as
    | { readonly excluded?: unknown }
    | null;
  if (!body || typeof body.excluded !== "boolean") {
    return NextResponse.json(
      { error: "Expected `{ excluded: boolean }`." },
      { status: 400 },
    );
  }
  const settings = await setDiagnosticsChatExcluded(viewer.id, id, body.excluded);
  return NextResponse.json({
    chatId: id,
    excluded: settings.excludedChatIds.includes(id),
  });
}
