import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import {
  previewStatementCsv,
  StatementError,
  statementRequest,
} from "@/lib/finance/statement-reconciliation";
import {
  changeStatement,
  listStatements,
  statementAccount,
  statementDetail,
} from "@/lib/finance/statement-store";

type Context = { params: Promise<{ id: string }> };

async function respond(request: Request, context: Context, run: (id: string) => Promise<unknown>) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const { id } = await context.params;
  try {
    const result = await withUserDb(session.user.id, () => run(id));
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    // Catch outside withUserDb so snapshot failures roll back the whole close.
    if (err instanceof StatementError) return Response.json({ error: err.message }, { status: err.status });
    return Response.json({ error: "Could not access statements. Please retry." }, { status: 500 });
  }
}

export async function GET(request: Request, context: Context) {
  return respond(request, context, async (id) => {
    const account = await statementAccount(id);
    const statementId = new URL(request.url).searchParams.get("statementId");
    return statementId ? statementDetail(account, statementId) : listStatements(account);
  });
}

export async function POST(request: Request, context: Context) {
  return respond(request, context, async (id) => {
    if (Number(request.headers.get("content-length")) > 2_000_000) {
      throw new StatementError("Choose a CSV under 1 MB.", 413);
    }
    const parsed = statementRequest.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new StatementError(`${issue.path.join(".") || "Statement"}: ${issue.message}`);
    }
    const action = parsed.data;
    if (action.action === "preview") {
      await statementAccount(id);
      return { rows: previewStatementCsv(action.csv, action) };
    }
    return changeStatement(id, action);
  });
}
