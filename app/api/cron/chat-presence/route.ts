import { sql } from "drizzle-orm";
import { safeEqualString } from "@/lib/crypto/secrets";
import { db } from "@/lib/db/client";
import { runCronJob } from "@/lib/observability/cron";
import { drainPresence } from "@/lib/push/presence-outbox";

export const maxDuration = 120;

/** Catch up even when every client disconnected during a turn. */
export async function GET(request: Request) {
  return runCronJob("chat-presence", async () => {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || !safeEqualString(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const [delivered] = await Promise.all([
      drainPresence(),
      db.execute(sql`delete from chat_preparation where created_at < now() - interval '1 day'`),
    ]);
    return Response.json({ delivered });
  });
}
