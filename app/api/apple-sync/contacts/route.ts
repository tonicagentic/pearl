import { NextResponse } from "next/server";

import {
  appleContactsSyncPayloadSchema,
  disconnectAppleSync,
  replaceAppleContactsSnapshot,
} from "@/lib/apple-sync/store";
import { PRIVATE_HEADERS, requireAppleSyncViewer } from "../_auth";

export async function POST(request: Request) {
  const auth = await requireAppleSyncViewer(request);
  if (!auth.ok) return auth.response;

  const raw = await request.json().catch(() => null);
  const parsed = appleContactsSyncPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Apple Contacts sync payload." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const result = await replaceAppleContactsSnapshot(auth.viewer.id, parsed.data);
  return NextResponse.json(result, { headers: PRIVATE_HEADERS });
}

export async function DELETE(request: Request) {
  const auth = await requireAppleSyncViewer(request);
  if (!auth.ok) return auth.response;

  await disconnectAppleSync(auth.viewer.id, "contacts");
  return NextResponse.json({ ok: true }, { headers: PRIVATE_HEADERS });
}
