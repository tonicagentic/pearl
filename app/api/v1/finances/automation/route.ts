import { z } from "zod";

import { previewBankRule } from "@/lib/finance/api-v1-classify";
import {
  listClassificationReviews,
  resolveClassificationReview,
  ReviewConflict,
} from "@/lib/finance/classification-review";
import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";

const id = z.string().trim().min(1).max(256);
const rule = z.object({
  name: id,
  pattern: z.string().trim().min(1).max(512),
  matchType: z.enum(["contains", "starts_with", "exact"]),
  categoryId: id.nullish(),
  contactId: id.nullish(),
  merchantId: id.nullish(),
  why: z.string().max(1000).nullish(),
});

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Response.json({ error: "Invalid offset." }, { status: 400 });
  }
  const data = await withUserDb(session.user.id, () => listClassificationReviews(10, offset));
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

/** Read-only preview. Do not send memo patterns or notes in a URL. */
export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const input = rule.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Check rule details." }, { status: 400 });
  try {
    const data = await withUserDb(session.user.id, () => previewBankRule(input.data));
    return Response.json(data);
  } catch {
    return Response.json({ error: "Could not preview. Check the selected targets and retry." }, { status: 400 });
  }
}

const resolution = z.object({
  id,
  action: z.enum(["keep", "undo", "correct", "pair"]),
  categoryId: id.optional(),
});

export async function PATCH(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const input = resolution.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid review action." }, { status: 400 });
  const { id, action, categoryId } = input.data;
  try {
    await withUserDb(session.user.id, () => resolveClassificationReview(id, action, categoryId));
  } catch (error) {
    if (error instanceof ReviewConflict) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    throw error;
  }
  if (action !== "keep") revalidateFinanceSpend(session.user.id);
  return Response.json({ ok: true });
}
