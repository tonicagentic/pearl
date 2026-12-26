import { NextResponse } from "next/server";

import {
  getDiagnosticsSettings,
  updateDiagnosticsSettings,
} from "@/lib/diagnostics/settings-store";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") return null;
  const canShareAiTraces = !viewer.isAnonymous &&
    (setupStatus.authMode === "vercel" || setupStatus.authMode === "email");
  return { viewer, canShareAiTraces };
}

export async function GET(request: Request) {
  const account = await requireViewer(request);
  if (!account) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  return NextResponse.json(await getDiagnosticsSettings(account.viewer.id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const account = await requireViewer(request);
  if (!account) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const body = (await request.json().catch(() => null)) as
    | {
        readonly shareDiagnostics?: unknown;
        readonly shareAiTraces?: unknown;
        readonly includeConversationContent?: unknown;
        readonly privateDailyReview?: unknown;
      }
    | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (
    (body.shareDiagnostics !== undefined &&
      typeof body.shareDiagnostics !== "boolean") ||
    (body.shareAiTraces !== undefined && typeof body.shareAiTraces !== "boolean") ||
    (body.includeConversationContent !== undefined &&
      typeof body.includeConversationContent !== "boolean") ||
    (body.privateDailyReview !== undefined &&
      typeof body.privateDailyReview !== "boolean")
  ) {
    return NextResponse.json(
      { error: "Diagnostics settings must be booleans." },
      { status: 400 },
    );
  }
  if (body.shareAiTraces !== undefined && !account.canShareAiTraces) {
    return NextResponse.json(
      { error: "Sign in to a personal account to manage AI trace sharing." },
      { status: 403 },
    );
  }

  const next = await updateDiagnosticsSettings(account.viewer.id, {
    ...(typeof body.shareDiagnostics === "boolean"
      ? { shareDiagnostics: body.shareDiagnostics }
      : {}),
    ...(typeof body.shareAiTraces === "boolean"
      ? { shareAiTraces: body.shareAiTraces }
      : {}),
    ...(typeof body.includeConversationContent === "boolean"
      ? { includeConversationContent: body.includeConversationContent }
      : {}),
    ...(typeof body.privateDailyReview === "boolean"
      ? { privateDailyReview: body.privateDailyReview }
      : {}),
  });
  return NextResponse.json(next, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
