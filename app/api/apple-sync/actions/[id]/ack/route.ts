import { NextResponse } from "next/server";
import { z } from "zod";

import { ackAppleDeviceAction } from "@/lib/apple-sync/store";
import { PRIVATE_HEADERS, requireAppleSyncViewer } from "../../../_auth";

const ackSchema = z.object({
  status: z.enum(["applied", "failed"]),
  error: z.string().max(1000).nullish(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAppleSyncViewer(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json(
      { error: "Missing action id." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const raw = await request.json().catch(() => null);
  const parsed = ackSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid action acknowledgement payload." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const updated = await ackAppleDeviceAction(auth.viewer.id, id.trim(), {
    status: parsed.data.status,
    error: parsed.data.error,
  });
  if (!updated) {
    return NextResponse.json(
      { error: "Action not found." },
      { status: 404, headers: PRIVATE_HEADERS },
    );
  }

  return NextResponse.json({ ok: true }, { headers: PRIVATE_HEADERS });
}
