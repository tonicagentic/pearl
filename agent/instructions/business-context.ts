import { defineDynamic, defineInstructions } from "eve/instructions";
import { and, eq, sql } from "drizzle-orm";

import { loadBusinessHub } from "@/lib/business/hubs";
import { db } from "@/lib/db/client";
import { chat } from "@/lib/db/schema";
import { withUserDb } from "@/lib/finance/db";

import { principalUserId } from "../lib/principal.ts";

const CAP = 8;

export default defineDynamic(async (ctx) => {
  const userId = principalUserId(ctx.session.auth.current);
  if (!userId) return null;

  const [row] = await db
    .select({ businessEntityId: chat.businessEntityId })
    .from(chat)
    .where(
      and(
        eq(chat.userId, userId),
        sql`(${chat.eveSession} ->> 'sessionId') = ${ctx.session.id}`,
      ),
    )
    .limit(1);
  if (!row?.businessEntityId) return null;

  const hub = await withUserDb(userId, async () =>
    loadBusinessHub(row.businessEntityId as string),
  ).catch(() => null);
  if (!hub) return null;

  const obligationLines = hub.obligations
    .slice(0, CAP)
    .map((item) => `- ${item.title} (${item.jurisdiction}) due ${item.dueDate} [${item.status}]`);
  const setupLines = hub.setupItems
    .filter((item) => item.status !== "done")
    .slice(0, CAP)
    .map((item) => `- ${item.title} (${item.category}) [${item.status}]`);

  return defineInstructions({
    role: "system",
    content: [
      `Active businesses hub: ${hub.primary.name} (id: ${hub.primary.id})`,
      `Members: ${hub.members.map((m) => m.name).join(", ") || "none"}`,
      "",
      "Upcoming obligations:",
      ...(obligationLines.length ? obligationLines : ["- none"]),
      "",
      "Open setup items:",
      ...(setupLines.length ? setupLines : ["- none"]),
      "",
      "When creating related chats, tasks, or plans in this thread, keep them scoped to this business hub unless the user says otherwise.",
    ].join("\n"),
  });
});
