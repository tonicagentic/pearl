import { desktopPage, ResetDesktopCursor } from "@/lib/desktop-replica/checkpoints";
import { desktopError, desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { applyDesktopMemory, desktopOperations } from "@/lib/desktop-replica/memory";
import { readDesktopContent } from "@/lib/desktop-replica/source";

export async function GET(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  const cursor = new URL(request.url).searchParams.get("cursor");
  try {
    const page = await desktopPage(scope.accountId, cursor, (knownBlobs, remember) =>
      readDesktopContent(scope, knownBlobs, remember));
    return Response.json(page, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof ResetDesktopCursor) return desktopError("Offline cursor expired or content changed. Start a new snapshot.", 410);
    return desktopError("Could not assemble the offline snapshot. Try again later.", 503);
  }
}

export async function POST(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  const reader = request.body?.getReader();
  if (!reader) return desktopError("An offline mutation batch is required.", 400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let body: unknown;
  try {
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 128 * 1024) return desktopError("The offline mutation batch is too large.", 413);
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return desktopError("The offline mutation batch must be JSON.", 400);
  } finally { await reader.cancel().catch(() => undefined); }
  const parsed = desktopOperations.safeParse(body);
  if (!parsed.success) return desktopError("Invalid offline memory mutation.", 400);
  try {
    const outcomes = [];
    for (const op of parsed.data.operations) outcomes.push(await applyDesktopMemory(scope, op));
    return Response.json({ outcomes }, { headers: privateHeaders });
  } catch {
    return desktopError("Could not sync offline edits. Retry the same mutation IDs.", 503);
  }
}
