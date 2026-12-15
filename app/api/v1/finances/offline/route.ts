import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { buildTransactionsPayload } from "@/lib/finance/api-v1";
import { financeWrite } from "@/lib/finance/manual-change";
import { commitFinanceWrite, FinanceConflict, financeVersions, historyRevision } from "@/lib/finance/offline";
import { PaymentError } from "@/lib/finance/tax/payment-ledger";
import { readInputs } from "../../tax/year-setup/inputs";
import { PUT as setup } from "../../tax/year-setup/route";
import { PUT as profile } from "../../tax/profile/route";
import { POST as income, DELETE as removeIncome } from "../../tax/activity/route";
import { POST as gain, DELETE as removeGain } from "../../tax/capital-gains/route";
import { PUT as expenses } from "../../tax/business-expenses/route";
import { POST as review } from "../../tax/business-expenses/reviewed/route";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const params = new URL(request.url).searchParams;
  const cursor = params.get("cursor") ?? undefined;
  if (cursor && (!cursor.split("|")[1] || !Number.isFinite(Date.parse(cursor.split("|")[0])))) {
    return Response.json({ error: "Invalid history cursor." }, { status: 400 });
  }
  return withUserDb(session.user.id, async () => Response.json(
    params.has("history") ? await buildTransactionsPayload({ cursor, limit: 100 })
      : params.has("stamp") ? { stamp: await historyRevision() }
        : { versions: await financeVersions(), stamp: await historyRevision() }, { headers },
  ));
}

// Reuse the strict tax endpoint validations and profile locks. withUserDb
// re-enters the surrounding transaction, so a failed handler must throw here.
const intents = { setup, income, removeIncome, gain, removeGain, expenses, review };
class Rejected extends Error {
  readonly response: Response;
  constructor(response: Response) { super(); this.response = response; }
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const parsed = financeWrite.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the manual edit." }, { status: 400 });
  try {
    const result = await withUserDb(session.user.id, () => commitFinanceWrite(parsed.data, async (change, revision) => {
      const fields = change.op === "profile.patch" ? change.data
        : { ...change.data.values, year: change.data.year, revision };
      const handler = change.op === "profile.patch" ? profile : intents[change.data.intent];
      const response = await handler(new Request(request.url, {
        method: "POST", headers: request.headers, body: JSON.stringify(fields),
      }));
      if (!response.ok) throw new Rejected(response);
      if (change.op === "profile.patch") return { id: "default", version: "" };
      const body = await response.json();
      const current = await readInputs(change.data.year);
      return { id: body.activity?.id ?? body.id ?? change.id, version: current.revision };
    }));
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof Rejected) return error.response;
    if (error instanceof FinanceConflict || error instanceof PaymentError) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && !("cause" in error) && !("code" in error)) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return Response.json({ error: "Could not sync this financial record." }, { status: 500 });
  }
}
