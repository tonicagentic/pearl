import { z } from "zod";
import { revalidatePath } from "next/cache";
import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { ReviewError } from "./document-review";

export const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export type DocumentContext = { params: Promise<{ id: string }> };

export async function documentApi(request: Request, run: (userId: string) => Promise<unknown>) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  try {
    const data = await run(session.user.id);
    if (data instanceof Response) return data;
    if (request.method !== "GET") {
      revalidatePath("/finances");
      revalidatePath("/taxes");
      revalidatePath("/");
    }
    return Response.json(data, { headers: privateHeaders });
  } catch (error) {
    const invalid = error instanceof z.ZodError || error instanceof SyntaxError;
    const message = error instanceof ReviewError ? error.message :
      invalid ? "Check the year, entity, amounts and required document fields." : "Unable to process tax documents. Refresh and retry.";
    return Response.json({ error: message }, {
      status: invalid || error instanceof ReviewError ? 400 : 500, headers: privateHeaders,
    });
  }
}

export function documentMutation(run: (id: string, body: unknown) => Promise<unknown>) {
  return (request: Request, ctx: DocumentContext) => documentApi(request, async (userId) => {
    const { id } = await ctx.params;
    const body = await request.json();
    // Catch only outside withUserDb: a failed posting must roll back the whole batch.
    const result = await withUserDb(userId, () => run(id, body));
    return { ok: true, documentId: id, ...(result ?? {}) };
  });
}
