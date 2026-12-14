import { withUserDb } from "@/lib/finance/db";
import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { listPlaidReviews, resolvePlaidReview } from "@/lib/finance/plaid-reviews";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";

const digest = /^[a-f0-9]{64}$/;

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const cursor = new URL(request.url).searchParams.get("cursor") ?? "";
  if (cursor && !digest.test(cursor)) {
    return Response.json({ error: "Invalid review cursor" }, { status: 400 });
  }
  return Response.json(await withUserDb(session.user.id, () => listPlaidReviews(cursor)));
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const { id, action } = await request.json().catch(() => null) ?? {};
  if (typeof id !== "string" || !digest.test(id) || !["keep", "skip", "import"].includes(action)) {
    return Response.json({ error: "Invalid bank review decision" }, { status: 400 });
  }
  const userId = session.user.id;
  const resolved = await withUserDb(userId, () => resolvePlaidReview(id, action));
  if (!resolved) {
    return Response.json({ error: "Bank change no longer available. Reload reviews." }, { status: 409 });
  }
  revalidateFinanceSpend(userId);
  const classificationQueued = action === "import" && deferPlaidClassification(userId, { added: 1 });
  return Response.json({ ok: true, classificationQueued });
}
