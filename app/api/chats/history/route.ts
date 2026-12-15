import { z } from "zod";
import { HISTORY_PAGE_SIZE } from "@/lib/chat/offline-history";
import { historyPage, transcriptPage } from "@/lib/db/offline-history";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const id = z.string().min(1).max(128);
const ids = z.array(id).min(1).max(HISTORY_PAGE_SIZE);
const pageRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list"), cursor: id.nullable(), ids: ids.optional() }),
  z.object({
    kind: z.literal("text"),
    ids,
    cursor: z.object({
      id,
      source: z.int().min(0).max(2),
      position: z.int().nonnegative(),
    }).nullable(),
  }),
]);

export async function POST(request: Request) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    // A successful empty manifest would purge the last good offline copy.
    return Response.json({ error: "Unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) return Response.json({ error: "Unauthorized." }, { status: 401 });

  const input = pageRequest.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid page." }, { status: 400 });
  const page = input.data;
  const data = page.kind === "list"
    ? await historyPage(viewer.id, page.cursor, page.ids)
    : await transcriptPage(viewer.id, page.ids, page.cursor);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
