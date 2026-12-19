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
  return NextResponse.json(await getDiagnosticsSettings(viewer.id));
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  const body = (await request.json().catch(() => null)) as
    | {
        readonly shareDiagnostics?: unknown;
        readonly includeConversationContent?: unknown;
        readonly privateDailyReview?: unknown;
      }
    | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (
    (body.shareDiagnostics !== undefined &&
      typeof body.shareDiagnostics !== "boolean") ||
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

  const next = await updateDiagnosticsSettings(viewer.id, {
    ...(typeof body.shareDiagnostics === "boolean"
      ? { shareDiagnostics: body.shareDiagnostics }
      : {}),
    ...(typeof body.includeConversationContent === "boolean"
      ? { includeConversationContent: body.includeConversationContent }
      : {}),
    ...(typeof body.privateDailyReview === "boolean"
      ? { privateDailyReview: body.privateDailyReview }
      : {}),
  });
  return NextResponse.json(next);
}
