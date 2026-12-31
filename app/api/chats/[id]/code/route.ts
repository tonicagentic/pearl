import { codeApi } from "@/lib/coder/code-api";
import { codeAction, codeQuery, reviewCheckout } from "@/lib/coder/code-review";
import { ProjectCodeError } from "@/lib/coder/project-code-model";
import { projectCodeWorkspace } from "@/lib/coder/project-code-workspace";
import { codeRuns, startCodeRun } from "@/lib/db/code-runs";

type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context) {
  return codeApi(request, async userId => {
    const { id: chatId } = await params;
    const query = codeQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) throw new ProjectCodeError("Invalid Code query.", 400);
    const input = query.data;
    const checkout = await projectCodeWorkspace({ userId, chatId }, input, request.signal);
    if (!checkout) throw new ProjectCodeError("Code session not found.", 404);
    if (input.action === "events") {
      const [run] = await codeRuns(chatId, checkout, input.runId);
      // Cursor is the number of UTF-16 units consumed. Status is repeated
      // so a disconnected reader can recover even when there was no output.
      return {
        runId: run.id, nextCursor: run.output.length,
        events: [
          ...(input.cursor < run.output.length ? [{ type: "output", data: run.output.slice(input.cursor) }] : []),
          { type: "status", status: run.status, exitCode: run.exitCode },
        ],
      };
    }
    const [review, runs] = await Promise.all([
      reviewCheckout(checkout, input, request.signal), codeRuns(chatId, checkout),
    ]);
    return { ...review, runs };
  });
}

export function POST(request: Request, { params }: Context) {
  return codeApi(request, async userId => {
    const { id: chatId } = await params;
    const parsed = codeAction.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ProjectCodeError("Invalid Code action or version.", 400);
    const input = parsed.data;
    const checkout = await projectCodeWorkspace({ userId, chatId }, input, request.signal);
    if (!checkout) throw new ProjectCodeError("Code session not found.", 404);
    if (input.action === "cancel") {
      // The command itself may have dirtied the tree. Bind cancellation to
      // its exact run and live sandbox session, not the obsolete Git hash.
      return { runs: await codeRuns(chatId, checkout, input.runId, true) };
    }
    const review = await reviewCheckout(checkout, input, request.signal);
    if (input.action === "run") {
      const runId = await startCodeRun(chatId, checkout, input.command);
      return { ...review, runId };
    }
    return review;
  });
}
